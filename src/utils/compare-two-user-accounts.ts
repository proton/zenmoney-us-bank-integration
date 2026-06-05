import {
  type AccountType,
  type Transaction,
  type TransactionUpdateType,
} from './typing.ts';
import { logger, debugStringForTransaction } from './logger.ts';
import {
  convertAccountToUpdate,
  convertBankTransaction,
  createDebtTransaction,
} from './converter.ts';
import inquirer from 'inquirer';
import {
  createDateWithoutTimeZone,
  daysDiff,
  getDateTwoWeeksAgo,
} from './date.ts';
import Zenmoney from '../zenmoney.ts';
import { dryRunPrefix, isDryRun } from './dry-run.ts';

export type UserAccountsComparisonResult = {
  missed: Transaction[];
  extra: Transaction[];
};

export function extractUserAccountTransactionAmount(
  tx: Transaction,
  relativeDebtAccountId: string,
  side: 'left' | 'right',
): number {
  if (side === 'left') {
    return tx.incomeAccount === relativeDebtAccountId
      ? -tx.outcome
      : tx.outcome;
  }

  return tx.outcomeAccount === relativeDebtAccountId ? -tx.income : tx.income;
}

export function compareForUserAccounts(
  leftTransactions: Transaction[],
  rightTransactions: Transaction[],
  leftDebtAccountId: string,
  rightDebtAccountId: string,
  maxDaysDiff: number = 3,
): UserAccountsComparisonResult {
  const rightPool: Transaction[] = [...rightTransactions];
  const extra: Transaction[] = [];

  for (const leftTx of leftTransactions) {
    const leftAmount = extractUserAccountTransactionAmount(
      leftTx,
      leftDebtAccountId,
      'left',
    );
    const idx = rightPool.findIndex((rightTx) => {
      const rightAmount = extractUserAccountTransactionAmount(
        rightTx,
        rightDebtAccountId,
        'right',
      );
      if (leftAmount !== rightAmount) {
        return false;
      }

      const diffDays = daysDiff(
        createDateWithoutTimeZone(leftTx.date),
        createDateWithoutTimeZone(rightTx.date),
      );
      return diffDays <= maxDaysDiff;
    });

    if (idx === -1) {
      extra.push(leftTx);
    } else {
      rightPool.splice(idx, 1);
    }
  }

  return { missed: rightPool, extra };
}

export class CompareTwoUserAccounts {
  left: Zenmoney;
  right?: Zenmoney;
  startDate: string = getDateTwoWeeksAgo();
  maxDaysDiff: number = 3;
  // Debt account title from Zenmoney in left account
  leftPayee?: string = 'Лёша Нестерук - USD';
  // Debt account title from Zenmoney in right account
  rightPayee?: string = 'Саша Космачев - USD';
  accountTitleForMissedTransactions?: string = 'Transfer';

  constructor(left: Zenmoney) {
    this.left = left;
    this.right = new Zenmoney('knazty', 'f77pKUjP');
  }

  async setup() {
    if (!this.right) {
      const answers = await inquirer.prompt([
        {
          type: 'input',
          name: 'otherUsername',
          message: 'Other Zenmoney username:',
          validate: (v: string) => !!v || 'Username is required',
        },
        {
          type: 'password',
          name: 'otherPassword',
          message: 'Other Zenmoney password:',
          mask: '*',
          validate: (v: string) => !!v || 'Password is required',
        },
      ]);

      const right = new Zenmoney(answers.otherUsername, answers.otherPassword);
      this.right = right;
    }

    if (!this.right.canSkipLogin()) {
      await this.right.login();
    }
    await this.right.syncDiff();

    const details = await inquirer.prompt([
      {
        type: 'input',
        name: 'startDate',
        message: 'Compare from date in format YYYY-MM-DD:',
        default: (): string => {
          return this.startDate;
        },
        validate(input) {
          const isValidDate = !isNaN(Date.parse(input));
          return (
            isValidDate || 'Please enter a valid date in YYYY-MM-DD format.'
          );
        },
      },
      {
        type: 'input',
        name: 'leftPayee',
        message: 'Debt account title (exact as in Zenmoney):',
        default: (): string => {
          return this.leftPayee || '';
        },
        validate: (v: string) => !!v || 'Debt account title is required',
      },
      {
        type: 'input',
        name: 'rightPayee',
        message:
          "Debt account title in other user's Zenmoney (exact as in Zenmoney):",
        default: (): string => {
          return this.rightPayee || '';
        },
        validate: (v: string) => !!v || 'Debt account title is required',
      },
      {
        type: 'input',
        name: 'accountTitleForMissedTransactions',
        message: 'Account title for missed transactions:',
        default: (): string => {
          return this.accountTitleForMissedTransactions || '';
        },
        validate: (v: string) => !!v || 'Account title is required',
      },
    ]);

    const {
      startDate,
      leftPayee,
      rightPayee,
      accountTitleForMissedTransactions,
    } = details;
    const account = this.left.getAccounts({
      title: accountTitleForMissedTransactions,
    })[0];

    if (!account) {
      throw new Error('Account not found');
    }

    const start = createDateWithoutTimeZone(startDate);
    const end = new Date();

    await this.compare(start, end, leftPayee, rightPayee, account.id);
  }

  async compare(
    startDate: Date,
    endDate: Date,
    leftPayee: string,
    rightPayee: string,
    accountIdForMissedTransactions?: string,
  ) {
    if (!this.right) {
      throw new Error('Right Zenmoney not set');
    }

    const debtAccountType: AccountType = 'debt';
    const leftDebtAccount = this.left.getAccounts({ type: debtAccountType })[0];
    const rightDebtAccount = this.right.getAccounts({
      type: debtAccountType,
    })[0];

    if (!leftDebtAccount || !rightDebtAccount) {
      throw new Error('Debt account not found');
    }

    const leftTransactions = this.left.getTransactions({
      startDate,
      endDate,
      payee: leftPayee,
      bankAccountId: leftDebtAccount.id,
    });

    const rightTransactions = this.right.getTransactions({
      startDate,
      endDate,
      payee: rightPayee,
      bankAccountId: rightDebtAccount.id,
    });

    const { missed, extra } = compareForUserAccounts(
      leftTransactions,
      rightTransactions,
      leftDebtAccount.id,
      rightDebtAccount.id,
      this.maxDaysDiff,
    );

    logger.debug(
      'Missed transactions:\n',
      missed
        .map((el) => debugStringForTransaction(el, rightDebtAccount.id))
        .join(',\n'),
    );
    logger.debug(
      'Extra transactions:\n',
      extra
        .map((el) => debugStringForTransaction(el, leftDebtAccount.id))
        .join(',\n'),
    );

    if (missed.length === 0 || !accountIdForMissedTransactions) {
      return;
    }

    if (isDryRun()) {
      logger.log(
        `${dryRunPrefix()} ${missed.length} missed user-account transactions would be used to create Zenmoney entries.`,
      );
      return;
    }

    const shouldAddTransactions = await this.askUserToAddTransactions();
    if (!shouldAddTransactions) {
      return;
    }

    const leftMerchant = this.left.getMerchant(leftPayee);
    const accountForExpenses = this.left.getAccount(
      accountIdForMissedTransactions,
    );
    if (!accountForExpenses || !leftMerchant) {
      throw new Error('Account or Merchant not found');
    }

    const transactionsForAdd: TransactionUpdateType[] = [];
    for (const tx of missed) {
      let amount = 0;
      const comment = tx.comment || '';
      const date = tx.date;
      if (tx.outcomeAccount == rightDebtAccount.id) {
        amount = -tx.outcome;
      }
      if (tx.incomeAccount == rightDebtAccount.id) {
        amount = tx.income;
      }

      const debt = createDebtTransaction(
        leftDebtAccount,
        accountForExpenses,
        amount,
        date,
        comment,
        leftMerchant,
      );
      transactionsForAdd.push(debt);

      if (amount > 0) {
        const expense = convertBankTransaction(
          { amount: -amount, date, comment },
          leftDebtAccount.user,
          [],
          accountForExpenses.id,
        );
        transactionsForAdd.push(expense);
      }
    }

    await this.left.syncDiff({
      transactions: transactionsForAdd,
      accounts: convertAccountToUpdate([accountForExpenses, leftDebtAccount]),
    });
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
