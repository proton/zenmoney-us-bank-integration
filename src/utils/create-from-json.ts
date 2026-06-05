import fs from 'fs';
import inquirer from 'inquirer';
import type Zenmoney from '../zenmoney.ts';
import {
  convertBankTransaction,
  createDebtTransaction,
  convertAccountToUpdate,
} from './converter.ts';
import { logger } from './logger.ts';
import { dryRunPrefix, isDryRun } from './dry-run.ts';
import type { TransactionUpdateType, Account } from './typing.ts';

type JSONTransaction = {
  type: 'expense' | 'income' | 'debt';
  date: string;
  amount: number;
  cashback: number;
  comment: string;
  account: string;
  debtPayee?: string;
  category?: string;
};

export class CreateFromJSON {
  zen: Zenmoney;

  constructor(zen: Zenmoney) {
    this.zen = zen;
  }

  async start() {
    const data = await this.readFile('transactionToAdd.json');
    if (data.length == 0) {
      logger.error('No data to create transactions from');
      return;
    }
    await this.create(data as JSONTransaction[]);
  }

  async readFile(path: string) {
    try {
      const json = await fs.promises.readFile(path, 'utf8');
      return JSON.parse(json);
    } catch (error) {
      logger.error('Error reading file:', error);
      return [];
    }
  }

  async create(array: JSONTransaction[]) {
    const transactionsForAdd: TransactionUpdateType[] = [];
    const accountsToUpdate: Account[] = [];

    const tags = this.zen.getTags();

    for (const tx of array) {
      const account = this.zen.getAccounts({ title: tx.account })[0];
      if (!account) {
        throw new Error(`Account not found: ${tx.account}`);
      }

      switch (tx.type) {
        case 'expense':
        case 'income': {
          const tagIds: string[] = [];
          if (tx.category) {
            const tagId = tags.find((t) => t.title === tx.category);
            if (tagId) {
              tagIds.push(tagId.id);
            } else {
              throw new Error(`Category not found: ${tx.category}`);
            }
          }

          const transaction = convertBankTransaction(
            {
              date: tx.date,
              amount: tx.amount,
              comment: tx.comment,
            },
            account.user,
            tagIds,
            account.id,
          );
          transactionsForAdd.push(transaction);
          if (!accountsToUpdate.find((a) => a.id === account.id)) {
            accountsToUpdate.push(account);
          }
          break;
        }
        case 'debt': {
          if (!tx.debtPayee) {
            throw new Error(`debtPayee is required for debt transactions`);
          }

          const debtAccount = this.zen.getAccounts({ type: 'debt' })[0];
          if (!debtAccount) {
            throw new Error('Debt account not found');
          }

          const merchant = this.zen.getMerchant(tx.debtPayee);
          if (!merchant) {
            throw new Error(`Merchant not found: ${tx.debtPayee}`);
          }

          const debt = createDebtTransaction(
            debtAccount,
            account,
            tx.amount,
            tx.date,
            tx.comment,
            merchant,
          );
          transactionsForAdd.push(debt);

          if (!accountsToUpdate.find((a) => a.id === account.id)) {
            accountsToUpdate.push(account);
          }
          if (!accountsToUpdate.find((a) => a.id === debtAccount.id)) {
            accountsToUpdate.push(debtAccount);
          }
          break;
        }
        default:
          throw new Error(`Unsupported transaction type: ${tx.type}`);
      }
    }

    if (transactionsForAdd.length == 0) {
      logger.log('No transactions to add');
      return;
    }

    logger.debug(
      'Transactions prepared from JSON:\n',
      transactionsForAdd.map(debugStringForUpdateTransaction).join('\n'),
    );

    if (isDryRun()) {
      logger.log(
        `${dryRunPrefix()} ${transactionsForAdd.length} transactions would be added to Zenmoney.`,
      );
      return;
    }

    const shouldAddTransactions = await this.askUserToAddTransactions();
    if (!shouldAddTransactions) {
      logger.log('Skipping adding transactions to Zenmoney.');
      return;
    }

    logger.log('Adding transactions to Zenmoney...');
    await this.zen.syncDiff({
      transactions: transactionsForAdd,
      accounts: convertAccountToUpdate(accountsToUpdate),
    });
    logger.log('Transactions added to Zenmoney');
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
}

function debugStringForUpdateTransaction(tx: TransactionUpdateType): string {
  const amount = tx.income > 0 ? tx.income : -tx.outcome;
  const comment = (tx.comment ?? '').trim().replaceAll('\n', '\\n ');
  return `${tx.date} ${amount}, ${comment}`;
}
