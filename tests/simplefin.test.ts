import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';

import {
  SimpleFinClient,
  buildAccountsRequest,
  convertSimpleFinTransactions,
  decodeSetupToken,
  simpleFinAccountKey,
  type SimpleFinAccountSet,
} from '../src/utils/simplefin.ts';

const fixture = JSON.parse(
  fs.readFileSync('./tests/data/simplefin-accounts.json', 'utf8'),
) as SimpleFinAccountSet;

test('decodeSetupToken returns the HTTPS claim URL', () => {
  const token = Buffer.from(
    'https://bridge.simplefin.org/simplefin/claim/demo',
  ).toString('base64');

  assert.equal(
    decodeSetupToken(token),
    'https://bridge.simplefin.org/simplefin/claim/demo',
  );
});

test('decodeSetupToken rejects non-HTTPS claim URLs', () => {
  const token = Buffer.from(
    'http://bridge.simplefin.org/simplefin/claim/demo',
  ).toString('base64');

  assert.throws(() => decodeSetupToken(token), /must use HTTPS/);
});

test('claimAccessUrl POSTs to decoded setup token and returns access URL', async () => {
  const setupToken = Buffer.from(
    'https://bridge.simplefin.org/simplefin/claim/demo',
  ).toString('base64');
  let requestedUrl = '';
  let requestedMethod = '';

  const client = new SimpleFinClient(async (input, init) => {
    requestedUrl = input.toString();
    requestedMethod = init?.method ?? '';
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => 'https://demo:secret@bridge.simplefin.org/simplefin',
      json: async () => ({}),
    };
  });

  const accessUrl = await client.claimAccessUrl(setupToken);

  assert.equal(
    requestedUrl,
    'https://bridge.simplefin.org/simplefin/claim/demo',
  );
  assert.equal(requestedMethod, 'POST');
  assert.equal(
    accessUrl,
    'https://demo:secret@bridge.simplefin.org/simplefin',
  );
});

test('buildAccountsRequest strips credentials and sends Basic Auth header', () => {
  const startDate = new Date('2026-02-01T00:00:00.000Z');
  const endDate = new Date('2026-02-28T00:00:00.000Z');

  const request = buildAccountsRequest({
    accessUrl: 'https://demo:secret@bridge.simplefin.org/simplefin',
    startDate,
    endDate,
    accountIds: ['ACT-1', 'ACT-2'],
    includePending: true,
  });

  const url = new URL(request.url);
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(
    url.origin + url.pathname,
    'https://bridge.simplefin.org/simplefin/accounts',
  );
  assert.equal(url.searchParams.get('version'), '2');
  assert.equal(url.searchParams.get('pending'), '1');
  assert.deepEqual(url.searchParams.getAll('account'), ['ACT-1', 'ACT-2']);
  assert.match(request.authorization, /^Basic /);
  assert.equal(
    Buffer.from(request.authorization.replace('Basic ', ''), 'base64').toString(
      'utf8',
    ),
    'demo:secret',
  );
});

test('getAccounts fetches accounts and fails on SimpleFIN errlist', async () => {
  const client = new SimpleFinClient(async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => '',
    json: async () => ({
      errlist: [{ code: 'con.auth', msg: 'Authentication required' }],
      accounts: [],
    }),
  }));

  await assert.rejects(
    client.getAccounts({
      accessUrl: 'https://demo:secret@bridge.simplefin.org/simplefin',
    }),
    /SimpleFIN returned errors: con.auth: Authentication required/,
  );
});

test('convertSimpleFinTransactions converts posted transactions and skips pending by default', () => {
  const account = fixture.accounts[0];

  const transactions = convertSimpleFinTransactions(account);

  assert.deepEqual(transactions, [
    {
      date: '2026-02-15',
      amount: -12.34,
      comment: 'Coffee Shop',
    },
    {
      date: '2026-02-16',
      amount: 50,
      comment: 'Refund',
    },
  ]);
});

test('convertSimpleFinTransactions can include pending transactions', () => {
  const account = fixture.accounts[0];

  const transactions = convertSimpleFinTransactions(account, {
    includePending: true,
  });

  assert.equal(transactions.length, 3);
  assert.deepEqual(transactions[2], {
    date: '2026-02-17',
    amount: -9.99,
    comment: 'Pending Lunch',
  });
});

test('simpleFinAccountKey combines connection and account ids', () => {
  assert.equal(simpleFinAccountKey(fixture.accounts[0]), 'CON-1:ACT-1');
});
