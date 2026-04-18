import test from 'node:test';
import assert from 'node:assert/strict';

import { CreateFromJSON } from '../src/utils/create-from-json.ts';
import type {
  AccountUpdateType,
  DiffUpdateData,
  TransactionUpdateType,
} from '../src/utils/typing.ts';
import {
  createAccount,
  createFakeZenmoneyClient,
  createMerchant,
  createTag,
  type ZenmoneyClient,
} from './test-utils.ts';

function expectPresent<T>(value: T | null | undefined): NonNullable<T> {
  assert.notEqual(value, null);
  assert.notEqual(value, undefined);
  return value as NonNullable<T>;
}

function createImporter(zen: ZenmoneyClient) {
  const importer = new CreateFromJSON(zen as never);
  importer.askUserToAddTransactions = async () => true;
  return importer;
}

test('create imports income transactions as bank-style income payloads', async () => {
  const account = createAccount({
    id: 'checking-1',
    user: 77,
    title: 'Main Checking',
  });
  const tag = createTag({ id: 'salary-tag', title: 'Salary' });
  let syncPayload: DiffUpdateData | undefined;

  const importer = createImporter(
    createFakeZenmoneyClient({
      accounts: [account],
      tags: [tag],
      syncDiff: async (payload) => {
        syncPayload = payload;
      },
    }),
  );

  await importer.create([
    {
      type: 'income',
      date: '2026-03-01',
      amount: 2500,
      cashback: 0,
      comment: 'Paycheck',
      account: account.title,
      category: tag.title,
    },
  ]);

  const payload = expectPresent(syncPayload);
  assert.equal(payload.transactions.length, 1);
  assert.deepEqual(
    payload.accounts.map((item: AccountUpdateType) => ({
      id: item.id,
      private: item.private,
      archive: item.archive,
      inBalance: item.inBalance,
      savings: item.savings,
      enableSMS: item.enableSMS,
    })),
    [
      {
        id: account.id,
        private: 0,
        archive: 0,
        inBalance: 1,
        savings: 0,
        enableSMS: 0,
      },
    ],
  );

  const transaction = payload.transactions[0] as TransactionUpdateType;
  assert.equal(transaction.date, '2026-03-01');
  assert.equal(transaction.income, 2500);
  assert.equal(transaction.outcome, 0);
  assert.equal(transaction.incomeAccount, account.id);
  assert.equal(transaction.outcomeAccount, account.id);
  assert.equal(transaction.comment, 'Paycheck');
  assert.deepEqual(transaction.tag, [tag.id]);
  assert.equal(transaction.merchant, null);
  assert.equal(transaction.payee, null);
});

test('create throws when income category is unknown', async () => {
  const account = createAccount({ title: 'Main Checking' });
  const importer = createImporter(
    createFakeZenmoneyClient({
      accounts: [account],
      tags: [],
    }),
  );

  await assert.rejects(
    importer.create([
      {
        type: 'income',
        date: '2026-03-01',
        amount: 100,
        cashback: 0,
        comment: 'Mystery income',
        account: account.title,
        category: 'Missing category',
      },
    ]),
    /Category not found: Missing category/,
  );
});

test('create imports mixed income and expense entries and updates the account once', async () => {
  const account = createAccount({ id: 'checking-1', title: 'Main Checking' });
  let syncPayload: DiffUpdateData | undefined;

  const importer = createImporter(
    createFakeZenmoneyClient({
      accounts: [account],
      syncDiff: async (payload) => {
        syncPayload = payload;
      },
    }),
  );

  await importer.create([
    {
      type: 'income',
      date: '2026-03-01',
      amount: 100,
      cashback: 0,
      comment: 'Refund',
      account: account.title,
    },
    {
      type: 'expense',
      date: '2026-03-02',
      amount: -40,
      cashback: 0,
      comment: 'Groceries',
      account: account.title,
    },
  ]);

  const payload = expectPresent(syncPayload);
  assert.equal(payload.transactions.length, 2);
  assert.equal(payload.accounts.length, 1);

  const income = payload.transactions.find(
    (item: TransactionUpdateType) => item.comment === 'Refund',
  );
  const expense = payload.transactions.find(
    (item: TransactionUpdateType) => item.comment === 'Groceries',
  );
  assert.ok(income);
  assert.ok(expense);
  assert.equal(income.income, 100);
  assert.equal(income.outcome, 0);
  assert.equal(expense.income, 0);
  assert.equal(expense.outcome, 40);
});

test('create throws for unsupported transaction types', async () => {
  const account = createAccount({ title: 'Main Checking' });
  const importer = createImporter(
    createFakeZenmoneyClient({
      accounts: [account],
    }),
  );

  await assert.rejects(
    importer.create([
      {
        type: 'transfer' as never,
        date: '2026-03-01',
        amount: 10,
        cashback: 0,
        comment: 'Unsupported',
        account: account.title,
      },
    ]),
    /Unsupported transaction type: transfer/,
  );
});

test('create preserves debt transaction behavior', async () => {
  const account = createAccount({
    id: 'checking-1',
    user: 77,
    title: 'Main Checking',
  });
  const debtAccount = createAccount({
    id: 'debt-1',
    user: 77,
    title: 'Debts',
    type: 'debt',
  });
  const merchant = createMerchant({
    id: 'merchant-1',
    user: 77,
    title: 'Friend',
  });
  let syncPayload: DiffUpdateData | undefined;

  const importer = createImporter(
    createFakeZenmoneyClient({
      accounts: [account, debtAccount],
      merchant,
      syncDiff: async (payload) => {
        syncPayload = payload;
      },
    }),
  );

  await importer.create([
    {
      type: 'debt',
      date: '2026-03-03',
      amount: 55,
      cashback: 0,
      comment: 'Dinner split',
      account: account.title,
      debtPayee: merchant.title,
    },
  ]);

  const payload = expectPresent(syncPayload);
  assert.equal(payload.transactions.length, 1);
  assert.equal(payload.accounts.length, 2);

  const transaction = payload.transactions[0] as TransactionUpdateType;
  assert.equal(transaction.income, 55);
  assert.equal(transaction.outcome, 55);
  assert.equal(transaction.incomeAccount, account.id);
  assert.equal(transaction.outcomeAccount, debtAccount.id);
  assert.equal(transaction.payee, merchant.title);
  assert.equal(transaction.merchant, merchant.id);
  assert.equal(transaction.comment, 'Dinner split');
});
