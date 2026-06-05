import test from 'node:test';
import assert from 'node:assert/strict';

import Zenmoney from '../src/Zenmoney.ts';
import { isDryRun } from '../src/utils/dry-run.ts';

test.afterEach(() => {
  delete process.env.DRY_RUN;
});

test('isDryRun recognizes enabled values', () => {
  for (const value of ['true', 'TRUE', '1', 'yes', 'y', 'on']) {
    process.env.DRY_RUN = value;
    assert.equal(isDryRun(), true);
  }
});

test('isDryRun rejects disabled or empty values', () => {
  for (const value of ['false', '0', 'no', '', 'off']) {
    process.env.DRY_RUN = value;
    assert.equal(isDryRun(), false);
  }
});

test('Zenmoney.syncDiff does not send update payloads in dry-run mode', async () => {
  process.env.DRY_RUN = 'true';
  const zen = new Zenmoney('dry-run-test-user', 'password');
  zen.user = {
    access_token: 'token',
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: 'refresh',
    serverTimestamp: 1,
  };

  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('fetch should not be called in dry-run update mode');
  }) as typeof fetch;

  try {
    await zen.syncDiff({
      transactions: [],
      accounts: [],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(fetchCalled, false);
});
