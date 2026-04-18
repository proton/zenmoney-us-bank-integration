import test from 'node:test';
import assert from 'node:assert/strict';
import inquirer from 'inquirer';

import {
  CompareTwoUserAccounts,
  compareForUserAccounts,
  extractUserAccountTransactionAmount,
} from '../src/utils/compare-two-user-accounts.ts';
import type {
  AccountUpdateType,
  DiffUpdateData,
  StorageFilter,
  TransactionUpdateType,
} from '../src/utils/typing.ts';
import {
  createZenTransferOrDebtStub,
  createFakeZenmoneyClient,
  createAccount,
  createMerchant,
  type ZenmoneyClient,
} from './test-utils.ts';

const originalPrompt = inquirer.prompt;

function expectPresent<T>(value: T | null | undefined): NonNullable<T> {
  assert.notEqual(value, null);
  assert.notEqual(value, undefined);
  return value as NonNullable<T>;
}

test.afterEach(() => {
  inquirer.prompt = originalPrompt;
});

function createComparer(left: ZenmoneyClient, right?: ZenmoneyClient) {
  const comparer = Object.create(
    CompareTwoUserAccounts.prototype,
  ) as CompareTwoUserAccounts;
  comparer.left = left as never;
  comparer.right = right as never;
  comparer.startDate = '2026-03-01';
  comparer.maxDaysDiff = 3;
  comparer.leftPayee = 'Left Payee';
  comparer.rightPayee = 'Right Payee';
  comparer.accountTitleForMissedTransactions = 'Transfer';
  return comparer;
}

test('extractUserAccountTransactionAmount normalizes left and right debt directions', () => {
  const leftDebtAccountId = 'left-debt';
  const rightDebtAccountId = 'right-debt';
  const leftLent = createZenTransferOrDebtStub(
    'left-1',
    '2026-03-10',
    15,
    'cash-account',
    leftDebtAccountId,
    'lent',
  );
  const leftBorrowed = createZenTransferOrDebtStub(
    'left-2',
    '2026-03-10',
    15,
    leftDebtAccountId,
    'cash-account',
    'borrowed',
  );
  const rightLent = createZenTransferOrDebtStub(
    'right-1',
    '2026-03-11',
    15,
    rightDebtAccountId,
    'other-account',
    'lent',
  );
  const rightBorrowed = createZenTransferOrDebtStub(
    'right-2',
    '2026-03-11',
    15,
    'other-account',
    rightDebtAccountId,
    'borrowed',
  );

  assert.equal(
    extractUserAccountTransactionAmount(leftLent, leftDebtAccountId, 'left'),
    -15,
  );
  assert.equal(
    extractUserAccountTransactionAmount(
      leftBorrowed,
      leftDebtAccountId,
      'left',
    ),
    15,
  );
  assert.equal(
    extractUserAccountTransactionAmount(rightLent, rightDebtAccountId, 'right'),
    -15,
  );
  assert.equal(
    extractUserAccountTransactionAmount(
      rightBorrowed,
      rightDebtAccountId,
      'right',
    ),
    15,
  );
});

test('compareForUserAccounts matches transactions within maxDaysDiff by default', () => {
  const leftDebtAccountId = 'left-debt';
  const rightDebtAccountId = 'right-debt';
  const left = createZenTransferOrDebtStub(
    'left-1',
    '2026-03-10',
    15,
    leftDebtAccountId,
    'cash-account',
    'borrowed',
  );
  const right = createZenTransferOrDebtStub(
    'right-1',
    '2026-03-13',
    15,
    'other-account',
    rightDebtAccountId,
    'borrowed',
  );

  const result = compareForUserAccounts(
    [left],
    [right],
    leftDebtAccountId,
    rightDebtAccountId,
  );

  assert.deepEqual(result, { missed: [], extra: [] });
});

test('compareForUserAccounts respects explicit maxDaysDiff override', () => {
  const leftDebtAccountId = 'left-debt';
  const rightDebtAccountId = 'right-debt';
  const left = createZenTransferOrDebtStub(
    'left-1',
    '2026-03-10',
    15,
    leftDebtAccountId,
    'cash-account',
    'borrowed',
  );
  const right = createZenTransferOrDebtStub(
    'right-1',
    '2026-03-13',
    15,
    'other-account',
    rightDebtAccountId,
    'borrowed',
  );

  const result = compareForUserAccounts(
    [left],
    [right],
    leftDebtAccountId,
    rightDebtAccountId,
    1,
  );

  assert.deepEqual(result.missed, [right]);
  assert.deepEqual(result.extra, [left]);
});

test('compareForUserAccounts rejects amount and date mismatches', () => {
  const leftDebtAccountId = 'left-debt';
  const rightDebtAccountId = 'right-debt';
  const leftTransactions = [
    createZenTransferOrDebtStub(
      'left-1',
      '2026-03-10',
      15,
      leftDebtAccountId,
      'cash-account',
      'borrowed',
    ),
    createZenTransferOrDebtStub(
      'left-2',
      '2026-03-10',
      25,
      leftDebtAccountId,
      'cash-account',
      'borrowed second',
    ),
  ];
  const rightTransactions = [
    createZenTransferOrDebtStub(
      'right-1',
      '2026-03-10',
      10,
      'other-account',
      rightDebtAccountId,
      'borrowed',
    ),
    createZenTransferOrDebtStub(
      'right-2',
      '2026-03-12',
      25,
      'other-account',
      rightDebtAccountId,
      'borrowed second',
    ),
  ];

  const result = compareForUserAccounts(
    leftTransactions,
    rightTransactions,
    leftDebtAccountId,
    rightDebtAccountId,
    1,
  );

  assert.deepEqual(result.missed, rightTransactions);
  assert.deepEqual(result.extra, leftTransactions);
});

test('compareForUserAccounts consumes duplicate matches one-to-one', () => {
  const leftDebtAccountId = 'left-debt';
  const rightDebtAccountId = 'right-debt';
  const leftTransactions = [
    createZenTransferOrDebtStub(
      'left-1',
      '2026-03-10',
      15,
      'cash-1',
      leftDebtAccountId,
      'lent 1',
    ),
    createZenTransferOrDebtStub(
      'left-2',
      '2026-03-10',
      15,
      'cash-1',
      leftDebtAccountId,
      'lent 2',
    ),
  ];
  const rightTransactions = [
    createZenTransferOrDebtStub(
      'right-1',
      '2026-03-10',
      15,
      rightDebtAccountId,
      'cash-2',
      'match',
    ),
  ];

  const result = compareForUserAccounts(
    leftTransactions,
    rightTransactions,
    leftDebtAccountId,
    rightDebtAccountId,
  );

  assert.deepEqual(result.missed, []);
  assert.deepEqual(result.extra, [leftTransactions[1]]);
});

test('compare throws when right account is not configured', async () => {
  const comparer = createComparer(createFakeZenmoneyClient(), undefined);

  await assert.rejects(
    comparer.compare(
      new Date('2026-03-01'),
      new Date('2026-03-31'),
      'Left Payee',
      'Right Payee',
      'expense-1',
    ),
    /Right Zenmoney not set/,
  );
});

test('compare throws when debt account is missing', async () => {
  const left = createFakeZenmoneyClient({ accounts: [] });
  const right = createFakeZenmoneyClient({
    accounts: [createAccount({ id: 'right-debt', type: 'debt' })],
  });
  const comparer = createComparer(left, right);

  await assert.rejects(
    comparer.compare(
      new Date('2026-03-01'),
      new Date('2026-03-31'),
      'Left Payee',
      'Right Payee',
      'expense-1',
    ),
    /Debt account not found/,
  );
});

test('compare returns early when no missed transactions or no target account id is provided', async () => {
  const leftDebtAccount = createAccount({ id: 'left-debt', type: 'debt' });
  const rightDebtAccount = createAccount({ id: 'right-debt', type: 'debt' });
  const sharedLeft = [
    createZenTransferOrDebtStub(
      'left-1',
      '2026-03-10',
      15,
      'cash-1',
      leftDebtAccount.id,
      'lent',
    ),
  ];
  const sharedRight = [
    createZenTransferOrDebtStub(
      'right-1',
      '2026-03-10',
      15,
      rightDebtAccount.id,
      'cash-2',
      'lent',
    ),
  ];

  let promptCalled = false;
  const left = createFakeZenmoneyClient({
    accounts: [leftDebtAccount],
    transactions: sharedLeft,
  });
  const right = createFakeZenmoneyClient({
    accounts: [rightDebtAccount],
    transactions: sharedRight,
  });
  const comparer = createComparer(left, right);
  comparer.askUserToAddTransactions = async () => {
    promptCalled = true;
    return true;
  };

  await comparer.compare(
    new Date('2026-03-01'),
    new Date('2026-03-31'),
    'Left Payee',
    'Right Payee',
    'expense-1',
  );
  await comparer.compare(
    new Date('2026-03-01'),
    new Date('2026-03-31'),
    'Left Payee',
    'Right Payee',
  );

  assert.equal(promptCalled, false);
});

test('compare uses class maxDaysDiff when matching transactions', async () => {
  const leftDebtAccount = createAccount({ id: 'left-debt', type: 'debt' });
  const rightDebtAccount = createAccount({ id: 'right-debt', type: 'debt' });
  const sharedLeft = [
    createZenTransferOrDebtStub(
      'left-1',
      '2026-03-10',
      15,
      'cash-1',
      leftDebtAccount.id,
      'lent',
    ),
  ];
  const sharedRight = [
    createZenTransferOrDebtStub(
      'right-1',
      '2026-03-13',
      15,
      rightDebtAccount.id,
      'cash-2',
      'lent',
    ),
  ];

  let promptCalled = false;
  const left = createFakeZenmoneyClient({
    accounts: [leftDebtAccount],
    transactions: sharedLeft,
  });
  const right = createFakeZenmoneyClient({
    accounts: [rightDebtAccount],
    transactions: sharedRight,
  });
  const comparer = createComparer(left, right);
  comparer.askUserToAddTransactions = async () => {
    promptCalled = true;
    return true;
  };

  await comparer.compare(
    new Date('2026-03-01'),
    new Date('2026-03-31'),
    'Left Payee',
    'Right Payee',
    'expense-1',
  );

  assert.equal(promptCalled, false);
});

test('compare uses overridden class maxDaysDiff when deciding missed transactions', async () => {
  const leftDebtAccount = createAccount({ id: 'left-debt', type: 'debt' });
  const rightDebtAccount = createAccount({ id: 'right-debt', type: 'debt' });
  const expenseAccount = createAccount({
    id: 'expense-1',
    type: 'checking',
    title: 'Transfer',
  });
  const merchant = createMerchant({
    id: 'merchant-1',
    user: 1,
    title: 'Left Payee',
  });
  let promptCalled = false;
  let syncPayload: DiffUpdateData | undefined;

  const left = createFakeZenmoneyClient({
    accounts: [leftDebtAccount],
    transactions: [
      createZenTransferOrDebtStub(
        'left-1',
        '2026-03-10',
        15,
        'cash-1',
        leftDebtAccount.id,
        'lent',
      ),
    ],
    merchant,
    accountById: { [expenseAccount.id]: expenseAccount },
    syncDiff: async (payload) => {
      syncPayload = payload;
    },
  });
  const right = createFakeZenmoneyClient({
    accounts: [rightDebtAccount],
    transactions: [
      createZenTransferOrDebtStub(
        'right-1',
        '2026-03-13',
        15,
        rightDebtAccount.id,
        'cash-2',
        'lent',
      ),
    ],
  });
  const comparer = createComparer(left, right);
  comparer.maxDaysDiff = 1;
  comparer.askUserToAddTransactions = async () => {
    promptCalled = true;
    return false;
  };

  await comparer.compare(
    new Date('2026-03-01'),
    new Date('2026-03-31'),
    'Left Payee',
    'Right Payee',
    expenseAccount.id,
  );

  assert.equal(promptCalled, true);
  assert.equal(syncPayload, undefined);
});

test('compare returns early when user declines adding missed transactions', async () => {
  const leftDebtAccount = createAccount({ id: 'left-debt', type: 'debt' });
  const rightDebtAccount = createAccount({ id: 'right-debt', type: 'debt' });
  const missed = createZenTransferOrDebtStub(
    'right-1',
    '2026-03-10',
    20,
    'cash-2',
    rightDebtAccount.id,
    'missed debt',
  );
  let syncCalls = 0;

  const left = createFakeZenmoneyClient({
    accounts: [leftDebtAccount],
    transactions: [],
    syncDiff: async () => {
      syncCalls += 1;
    },
  });
  const right = createFakeZenmoneyClient({
    accounts: [rightDebtAccount],
    transactions: [missed],
  });
  const comparer = createComparer(left, right);
  comparer.askUserToAddTransactions = async () => false;

  await comparer.compare(
    new Date('2026-03-01'),
    new Date('2026-03-31'),
    'Left Payee',
    'Right Payee',
    'expense-1',
  );

  assert.equal(syncCalls, 0);
});

test('compare throws when approved add is missing merchant or destination account', async () => {
  const leftDebtAccount = createAccount({ id: 'left-debt', type: 'debt' });
  const rightDebtAccount = createAccount({ id: 'right-debt', type: 'debt' });
  const missed = createZenTransferOrDebtStub(
    'right-1',
    '2026-03-10',
    20,
    'cash-2',
    rightDebtAccount.id,
    'missed debt',
  );

  const left = createFakeZenmoneyClient({
    accounts: [leftDebtAccount],
    transactions: [],
    merchant: null,
    accountById: {},
  });
  const right = createFakeZenmoneyClient({
    accounts: [rightDebtAccount],
    transactions: [missed],
  });
  const comparer = createComparer(left, right);
  comparer.askUserToAddTransactions = async () => true;

  await assert.rejects(
    comparer.compare(
      new Date('2026-03-01'),
      new Date('2026-03-31'),
      'Left Payee',
      'Right Payee',
      'expense-1',
    ),
    /Account or Merchant not found/,
  );
});

test('compare creates sync payload for missed incoming and outgoing debt transactions', async () => {
  const leftDebtAccount = createAccount({
    id: 'left-debt',
    type: 'debt',
    user: 77,
    title: 'Left Debt',
  });
  const rightDebtAccount = createAccount({
    id: 'right-debt',
    type: 'debt',
    user: 88,
    title: 'Right Debt',
  });
  const expenseAccount = createAccount({
    id: 'expense-1',
    type: 'checking',
    title: 'Transfer',
  });
  const merchant = createMerchant({
    id: 'merchant-1',
    user: 77,
    title: 'Left Payee',
  });
  const filters: StorageFilter[] = [];
  let syncPayload: DiffUpdateData | undefined;

  const missedIncoming = createZenTransferOrDebtStub(
    'right-1',
    '2026-03-10',
    20,
    'cash-2',
    rightDebtAccount.id,
    'incoming to debt',
  );
  const missedOutgoing = createZenTransferOrDebtStub(
    'right-2',
    '2026-03-11',
    35,
    rightDebtAccount.id,
    'cash-2',
    'outgoing from debt',
  );

  const left = createFakeZenmoneyClient({
    accounts: [leftDebtAccount],
    transactions: [],
    merchant,
    accountById: { [expenseAccount.id]: expenseAccount },
    onGetTransactions(filter) {
      filters.push(filter);
    },
    syncDiff: async (payload) => {
      syncPayload = payload;
    },
  });
  const right = createFakeZenmoneyClient({
    accounts: [rightDebtAccount],
    transactions: [missedIncoming, missedOutgoing],
    onGetTransactions(filter) {
      filters.push(filter);
    },
  });
  const comparer = createComparer(left, right);
  comparer.askUserToAddTransactions = async () => true;

  const startDate = new Date('2026-03-01');
  const endDate = new Date('2026-03-31');
  await comparer.compare(
    startDate,
    endDate,
    'Left Payee',
    'Right Payee',
    expenseAccount.id,
  );

  assert.equal(filters.length, 2);
  assert.deepEqual(filters[0], {
    startDate,
    endDate,
    payee: 'Left Payee',
    bankAccountId: leftDebtAccount.id,
  });
  assert.deepEqual(filters[1], {
    startDate,
    endDate,
    payee: 'Right Payee',
    bankAccountId: rightDebtAccount.id,
  });

  const payload = expectPresent(syncPayload);
  assert.equal(payload.transactions.length, 3);
  assert.deepEqual(
    payload.accounts.map((account: AccountUpdateType) => ({
      id: account.id,
      private: account.private,
      archive: account.archive,
      inBalance: account.inBalance,
      savings: account.savings,
      enableSMS: account.enableSMS,
    })),
    [
      {
        id: expenseAccount.id,
        private: 0,
        archive: 0,
        inBalance: 1,
        savings: 0,
        enableSMS: 0,
      },
      {
        id: leftDebtAccount.id,
        private: 0,
        archive: 0,
        inBalance: 1,
        savings: 0,
        enableSMS: 0,
      },
    ],
  );

  const negativeDebt = payload.transactions.find(
    (transaction: TransactionUpdateType) =>
      transaction.comment === 'outgoing from debt' &&
      transaction.payee === merchant.title,
  );
  const positiveDebt = payload.transactions.find(
    (transaction: TransactionUpdateType) =>
      transaction.comment === 'incoming to debt' &&
      transaction.payee === merchant.title,
  );
  const expense = payload.transactions.find(
    (transaction: TransactionUpdateType) =>
      transaction.comment === 'incoming to debt' && transaction.payee === null,
  );

  assert.ok(negativeDebt);
  assert.ok(positiveDebt);
  assert.ok(expense);

  assert.equal(negativeDebt.date, '2026-03-11');
  assert.equal(negativeDebt.income, 35);
  assert.equal(negativeDebt.outcome, 35);
  assert.equal(negativeDebt.incomeAccount, leftDebtAccount.id);
  assert.equal(negativeDebt.outcomeAccount, expenseAccount.id);
  assert.equal(negativeDebt.payee, merchant.title);
  assert.equal(negativeDebt.comment, 'outgoing from debt');
  assert.equal(negativeDebt.merchant, merchant.id);

  assert.equal(positiveDebt.date, '2026-03-10');
  assert.equal(positiveDebt.income, 20);
  assert.equal(positiveDebt.outcome, 20);
  assert.equal(positiveDebt.incomeAccount, expenseAccount.id);
  assert.equal(positiveDebt.outcomeAccount, leftDebtAccount.id);
  assert.equal(positiveDebt.payee, merchant.title);
  assert.equal(positiveDebt.comment, 'incoming to debt');
  assert.equal(positiveDebt.merchant, merchant.id);

  assert.equal(expense.date, '2026-03-10');
  assert.equal(expense.income, 0);
  assert.equal(expense.outcome, 20);
  assert.equal(expense.incomeAccount, expenseAccount.id);
  assert.equal(expense.outcomeAccount, expenseAccount.id);
  assert.equal(expense.comment, 'incoming to debt');
  assert.equal(expense.payee, null);
  assert.equal(expense.merchant, null);
});
