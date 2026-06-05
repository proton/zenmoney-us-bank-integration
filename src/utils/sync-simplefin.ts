import inquirer from 'inquirer';
import type Zenmoney from '../zenmoney.ts';
import {
  convertAccountToUpdate,
  convertBankTransaction,
} from './converter.ts';
import { compareForBank } from './comparing.ts';
import {
  SimpleFinClient,
  convertSimpleFinTransactions,
  simpleFinAccountKey,
  type SimpleFinAccount,
} from './simplefin.ts';
import {
  debugStringForBankTransaction,
  debugStringForTransaction,
  logger,
} from './logger.ts';
import { dryRunPrefix, isDryRun } from './dry-run.ts';
import type {
  Account,
  BankTransaction,
  TransactionUpdateType,
} from './typing.ts';

type SimpleFinSyncOptions = {
  lookbackDays?: number;
  includePending?: boolean;
};

export class SyncSimpleFin {
  private zen: Zenmoney;
  private client: SimpleFinClient;

  constructor(zen: Zenmoney, client = new SimpleFinClient()) {
    this.zen = zen;
    this.client = client;
  }

  async start() {
    const accessUrl = await this.resolveAccessUrl();
    const options = await this.askSyncOptions();
    await this.sync(accessUrl, options);
  }

  async sync(accessUrl: string, options: SimpleFinSyncOptions = {}) {
    const lookbackDays = options.lookbackDays ?? 30;
    const includePending = options.includePending ?? false;
    const { startDate, endDate } = createSimpleFinDateRange(lookbackDays);

    logger.log(`Downloading SimpleFIN transactions for ${lookbackDays} days`);
    const accountSet = await this.client.getAccounts({
      accessUrl,
      startDate,
      endDate,
      includePending,
    });

    const mappings = await this.resolveAccountMappings(accountSet.accounts);
    const transactionsToAdd: TransactionUpdateType[] = [];
    const accountsToUpdate: Account[] = [];

    for (const simpleFinAccount of accountSet.accounts) {
      const zenAccountId = mappings[simpleFinAccountKey(simpleFinAccount)];
      if (!zenAccountId) {
        continue;
      }

      const zenAccount = this.zen.getAccount(zenAccountId);
      if (!zenAccount) {
        logger.warn(
          `Skipping SimpleFIN account "${simpleFinAccount.name}": mapped ZenMoney account was not found.`,
        );
        continue;
      }

      let bankTransactions: BankTransaction[];
      try {
        bankTransactions = convertSimpleFinTransactions(simpleFinAccount, {
          includePending,
        }).sort((a, b) => +new Date(b.date) - +new Date(a.date));
      } catch (error) {
        logger.warn(error);
        continue;
      }

      if (bankTransactions.length === 0) {
        logger.log(`No SimpleFIN transactions for ${simpleFinAccount.name}`);
        continue;
      }

      const zenTransactions = this.zen.getTransactions({
        startDate,
        endDate,
        bankAccountId: zenAccount.id,
      });

      const { missingInZenmoney, extraInZenmoney } = compareForBank(
        zenTransactions,
        bankTransactions,
        zenAccount.id,
      );

      logger.log(
        `${simpleFinAccount.name} -> ${zenAccount.title}: ${missingInZenmoney.length} missing, ${extraInZenmoney.length} extra`,
      );

      if (missingInZenmoney.length) {
        logger.debug(
          'Missing in Zenmoney (should be imported):\n',
          missingInZenmoney.map(debugStringForBankTransaction).join('\n'),
        );
      }

      if (extraInZenmoney.length) {
        logger.debug(
          'Extra in Zenmoney (not in SimpleFIN):\n',
          extraInZenmoney.map((el) => debugStringForTransaction(el)).join('\n'),
        );
      }

      for (const tx of missingInZenmoney) {
        transactionsToAdd.push(
          convertBankTransaction(tx, zenAccount.user, [], zenAccount.id),
        );
      }

      if (
        missingInZenmoney.length > 0 &&
        !accountsToUpdate.find((account) => account.id === zenAccount.id)
      ) {
        accountsToUpdate.push(zenAccount);
      }
    }

    if (transactionsToAdd.length === 0) {
      logger.log('No missing SimpleFIN transactions to add to Zenmoney.');
      return;
    }

    if (isDryRun()) {
      logger.log(
        `${dryRunPrefix()} ${transactionsToAdd.length} SimpleFIN transactions would be added to Zenmoney.`,
      );
      return;
    }

    const shouldAddTransactions = await this.askUserToAddTransactions(
      transactionsToAdd.length,
    );
    if (!shouldAddTransactions) {
      logger.log('Skipping adding SimpleFIN transactions to Zenmoney.');
      return;
    }

    await this.zen.syncDiff({
      transactions: transactionsToAdd,
      accounts: convertAccountToUpdate(accountsToUpdate),
    });
    logger.log('SimpleFIN transactions added to Zenmoney.');
  }

  private async resolveAccessUrl(): Promise<string> {
    const accessUrl = process.env.SIMPLEFIN_ACCESS_URL?.trim();
    if (accessUrl) {
      return accessUrl;
    }

    const setupTokenFromEnv = process.env.SIMPLEFIN_SETUP_TOKEN?.trim();
    const setupToken = setupTokenFromEnv || (await this.askSetupToken());
    const claimedAccessUrl = await this.client.claimAccessUrl(setupToken);

    logger.log('SimpleFIN Access URL claimed. Add this line to .env:');
    logger.log(`SIMPLEFIN_ACCESS_URL="${claimedAccessUrl}"`);

    return claimedAccessUrl;
  }

  private async askSetupToken(): Promise<string> {
    const { setupToken } = await inquirer.prompt([
      {
        type: 'password',
        name: 'setupToken',
        message: 'SimpleFIN Setup Token:',
        mask: '*',
        validate: (value: string) =>
          value.trim() ? true : 'SimpleFIN Setup Token is required',
      },
    ]);

    return setupToken.trim();
  }

  private async askSyncOptions(): Promise<SimpleFinSyncOptions> {
    const defaultLookbackDays = getLookbackDaysFromEnv();
    const { lookbackDays, includePending } = await inquirer.prompt([
      {
        type: 'input',
        name: 'lookbackDays',
        message: 'How many days should SimpleFIN sync?',
        default: defaultLookbackDays.toString(),
        validate: (value: string) => {
          const days = Number(value);
          if (!Number.isInteger(days) || days < 1 || days > 90) {
            return 'Enter an integer between 1 and 90.';
          }
          return true;
        },
      },
      {
        type: 'confirm',
        name: 'includePending',
        message: 'Include pending SimpleFIN transactions?',
        default: process.env.SIMPLEFIN_INCLUDE_PENDING === 'true',
      },
    ]);

    return {
      lookbackDays: Number(lookbackDays),
      includePending,
    };
  }

  private async resolveAccountMappings(
    simpleFinAccounts: SimpleFinAccount[],
  ): Promise<Record<string, string>> {
    const mappings = this.zen.storage.getSimpleFinMappings();
    const zenAccounts = this.zen.getAccounts({
      archive: false,
      inBalance: true,
    });
    let changed = false;

    for (const simpleFinAccount of simpleFinAccounts) {
      const key = simpleFinAccountKey(simpleFinAccount);

      if (simpleFinAccount.currency !== 'USD') {
        logger.warn(
          `Skipping SimpleFIN account "${simpleFinAccount.name}": unsupported currency ${simpleFinAccount.currency}.`,
        );
        mappings[key] = '';
        changed = true;
        continue;
      }

      if (Object.hasOwn(mappings, key)) {
        if (!mappings[key]) {
          continue;
        }

        const mappedAccount = this.zen.getAccount(mappings[key]);
        if (!mappedAccount) {
          logger.warn(
            `SimpleFIN account "${simpleFinAccount.name}" is mapped to a missing ZenMoney account. Please map it again.`,
          );
        } else {
          continue;
        }
      }

      if (zenAccounts.length === 0) {
        logger.warn(
          `Skipping SimpleFIN account "${simpleFinAccount.name}": no active ZenMoney accounts found.`,
        );
        mappings[key] = '';
        changed = true;
        continue;
      }

      const { zenAccountId } = await inquirer.prompt([
        {
          type: 'list',
          name: 'zenAccountId',
          message: `Map SimpleFIN "${simpleFinAccount.name}" (${simpleFinAccount.currency}, balance ${simpleFinAccount.balance}) to ZenMoney account:`,
          choices: [
            { name: 'Skip this SimpleFIN account', value: '' },
            ...zenAccounts.map((account) => ({
              name: account.title,
              value: account.id,
            })),
          ],
          pageSize: 12,
        },
      ]);

      mappings[key] = zenAccountId;
      changed = true;
    }

    if (changed) {
      this.zen.storage.saveSimpleFinMappings(mappings);
    }

    return mappings;
  }

  async askUserToAddTransactions(count: number): Promise<boolean> {
    const { choice } = await inquirer.prompt([
      {
        type: 'list',
        name: 'choice',
        message: `Add ${count} SimpleFIN transactions to Zenmoney?`,
        choices: ['yes', 'no'],
      },
    ]);

    return choice === 'yes';
  }
}

function createSimpleFinDateRange(lookbackDays: number): {
  startDate: Date;
  endDate: Date;
} {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - lookbackDays);
  startDate.setHours(0, 0, 0, 0);

  const endDate = new Date();
  endDate.setDate(endDate.getDate() + 1);
  endDate.setHours(0, 0, 0, 0);

  return { startDate, endDate };
}

function getLookbackDaysFromEnv(): number {
  const value = Number(process.env.SIMPLEFIN_LOOKBACK_DAYS);
  if (Number.isInteger(value) && value >= 1 && value <= 90) {
    return value;
  }
  return 30;
}
