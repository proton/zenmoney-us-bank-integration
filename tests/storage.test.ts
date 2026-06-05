import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { join } from 'path';
import Storage from '../src/utils/storage.ts';
import type { Account } from '../src/utils/typing.ts';
import { createAccount } from './test-utils.ts';

const username = 'storage-get-accounts-test-user';
const storage = new Storage(username);
const userDir = storage.getUserDir();
const accountsPath = join(userDir, storage.accounts);

test.beforeEach(() => {
  fs.rmSync(userDir, { recursive: true, force: true });
  fs.mkdirSync(userDir, { recursive: true });

  const accounts: Account[] = [
    createAccount({
      id: '1',
      title: 'Alpha Checking',
      inBalance: true,
      archive: false,
      type: 'checking',
    }),
    createAccount({
      id: '2',
      title: 'Bravo Archived',
      inBalance: true,
      archive: true,
      type: 'checking',
    }),
    createAccount({
      id: '3',
      title: 'Charlie Off Balance',
      inBalance: false,
      archive: false,
      type: 'cash',
    }),
    createAccount({
      id: '4',
      title: 'Debts',
      inBalance: true,
      archive: false,
      type: 'debt',
    }),
  ];

  fs.writeFileSync(accountsPath, JSON.stringify(accounts, null, 2), 'utf8');
});

test.after(() => {
  fs.rmSync(userDir, { recursive: true, force: true });
});

test('getAccounts defaults to non-archived accounts sorted by title', () => {
  const result = storage.getAccounts();

  assert.deepEqual(
    result.map((account) => account.title),
    ['Alpha Checking', 'Charlie Off Balance', 'Debts'],
  );
});

test('getAccounts applies title and type on top of default filters', () => {
  const result = storage.getAccounts({ title: 'de', type: 'debt' });

  assert.deepEqual(
    result.map((account) => account.title),
    ['Debts'],
  );
});

test('getAccounts allows explicit inBalance override', () => {
  const result = storage.getAccounts({ inBalance: false });

  assert.deepEqual(
    result.map((account) => account.title),
    ['Charlie Off Balance'],
  );
});

test('getAccounts allows explicit archive override', () => {
  const result = storage.getAccounts({ archive: true });

  assert.deepEqual(
    result.map((account) => account.title),
    ['Bravo Archived'],
  );
});

test('getAccounts combines explicit archive and inBalance filters', () => {
  const result = storage.getAccounts({
    archive: false,
    inBalance: true,
    type: 'checking',
  });

  assert.deepEqual(
    result.map((account) => account.title),
    ['Alpha Checking'],
  );
});

test('saves and reads SimpleFIN account mappings', () => {
  const mapping = {
    'CON-1:ACT-1': '1',
    'CON-2:ACT-9': '4',
  };

  storage.saveSimpleFinMappings(mapping);

  assert.deepEqual(storage.getSimpleFinMappings(), mapping);
});
