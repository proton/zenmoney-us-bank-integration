import inquirer from 'inquirer';
import {
  convertQifToZenmoney,
  convertBankTransaction,
  convertAccountToUpdate,
} from './converter.ts';
import { parseFile } from './qif2json.ts';
import type Zenmoney from '../zenmoney.ts';
import {
  logger,
  debugStringForBankTransaction,
  debugStringForTransaction,
} from './logger.ts';
import { type Account, type BankTransaction } from './typing.ts';
import { compareForBank } from './comparing.ts';
import { createDateWithoutTimeZone } from './date.ts';
import { dryRunPrefix, isDryRun } from './dry-run.ts';

export class CompareTransactionsWithBank {
  async compare(zen: Zenmoney, accountId: string, filePath: string) {
    const account = zen.getAccount(accountId);

    if (!account) {
      throw new Error('Account not found');
    }

    const bankTransactions = await this.loadTransactions(filePath, account);

    if (bankTransactions.length === 0) {
      throw new Error('No bank transactions found');
    }

    bankTransactions.sort((a, b) => {
      return +new Date(b.date) - +new Date(a.date);
    });
    const startDateText = bankTransactions[bankTransactions.length - 1].date;
    const endDateText = bankTransactions[0].date;

    const maxDaysDiff = 3;
    const startDate = createDateWithoutTimeZone(startDateText);
    // startDate.setUTCDate(startDate.getUTCDate() - maxDaysDiff);
    const endDate = createDateWithoutTimeZone(endDateText);
    // endDate.setUTCDate(endDate.getUTCDate() + maxDaysDiff);

    const zenTransactions = zen.getTransactions({
      startDate,
      endDate,
      bankAccountId: accountId,
    });

    const { missingInZenmoney, extraInZenmoney } = compareForBank(
      zenTransactions,
      bankTransactions,
      accountId,
      maxDaysDiff,
    );

    if (missingInZenmoney.length) {
      logger.debug(
        'Missing in Zenmoney (should be imported):\n',
        missingInZenmoney.map(debugStringForBankTransaction).join('\n'),
      );
    }

    if (extraInZenmoney.length) {
      logger.debug(
        'Extra in Zenmoney (not in bank):\n',
        extraInZenmoney.map((el) => debugStringForTransaction(el)).join('\n'),
      );
    }

    if (missingInZenmoney.length === 0) {
      console.log('No missing transactions to add to Zenmoney.');
      return;
    }

    if (isDryRun()) {
      logger.log(
        `${dryRunPrefix()} ${missingInZenmoney.length} transactions would be added to Zenmoney.`,
      );
      return;
    }

    const shouldAddTransactions = await this.askUserToAddTransactions();
    if (!shouldAddTransactions) {
      logger.log('Skipping adding transactions to Zenmoney.');
      return;
    }

    const transactions = missingInZenmoney.map((tx) =>
      convertBankTransaction(tx, account.user, [], account.id),
    );

    await zen.syncDiff({
      transactions: transactions,
      accounts: convertAccountToUpdate([account]),
    });

    logger.log('Transactions added to Zenmoney.');
  }

  async askUserToAddTransactions(): Promise<boolean> {
    const { choice } = await inquirer.prompt([
      {
        type: 'list',
        name: 'choice',
        message: 'Do you want to add these transactions to Zenmoney? (y/n): ',
        choices: ['yes', 'no'],
      },
    ]);

    return choice === 'yes';
  }

  async loadTransactions(
    filePath: string,
    account: Account,
  ): Promise<BankTransaction[]> {
    const ext = filePath.split('.').pop()?.toLowerCase();
    let transactions: BankTransaction[] = [];
    switch (ext) {
      case 'csv': {
        const { parseCSVToBankTx } = await import('./csv-parser.ts');
        const title = account.title.toLowerCase();
        const banksForInvdertSign = [
          'amex',
          'american express',
          'discover',
          'city',
          'apple',
        ];
        const invertSign = banksForInvdertSign.some((bank) =>
          title.toLocaleLowerCase().includes(bank),
        );
        transactions = await parseCSVToBankTx(filePath, invertSign);
        break;
      }
      case 'qif':
        transactions = await this.parseQifFile(filePath);
        break;
      default:
        throw new Error(`Unsupported file extension: ${ext}`);
    }

    const skipTxWithComments = [
      'Account Hold for Open Authorization',
      'Reversal of General Account Hold',
    ];

    transactions = transactions.filter((tx) => {
      if (tx.comment) {
        return !skipTxWithComments.some((skipComment) =>
          tx.comment.includes(skipComment),
        );
      }
      return true;
    });
    return transactions;
  }

  async parseQifFile(filePath: string): Promise<BankTransaction[]> {
    const result = await parseFile(filePath, { dateFormat: 'us' });
    const bankTransactions = convertQifToZenmoney(result);
    return bankTransactions;
  }
}
