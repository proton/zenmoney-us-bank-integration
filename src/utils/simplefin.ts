import { dateToZenmoneyTextFormat } from './date.ts';
import type { BankTransaction } from './typing.ts';

type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'statusText' | 'text' | 'json'>>;

export type SimpleFinError = {
  code: string;
  msg?: string;
  message?: string;
  conn_id?: string;
  account_id?: string;
};

export type SimpleFinConnection = {
  conn_id: string;
  name: string;
  org_id: string;
  org_name?: string;
  org_url?: string;
  sfin_url: string;
};

export type SimpleFinTransaction = {
  id: string;
  posted: number;
  amount: string;
  description: string;
  transacted_at?: number;
  pending?: boolean;
  extra?: Record<string, unknown>;
};

export type SimpleFinAccount = {
  id: string;
  name: string;
  conn_id: string;
  conn_name?: string;
  currency: string;
  balance: string;
  'available-balance'?: string;
  'balance-date': number;
  transactions?: SimpleFinTransaction[];
  extra?: Record<string, unknown>;
};

export type SimpleFinAccountSet = {
  errlist?: SimpleFinError[];
  errors?: string[];
  connections?: SimpleFinConnection[];
  accounts: SimpleFinAccount[];
};

export type SimpleFinAccountsOptions = {
  accessUrl: string;
  startDate?: Date;
  endDate?: Date;
  accountIds?: string[];
  includePending?: boolean;
};

export class SimpleFinClient {
  private fetchImpl: FetchLike;

  constructor(fetchImpl: FetchLike = fetch) {
    this.fetchImpl = fetchImpl;
  }

  async claimAccessUrl(setupToken: string): Promise<string> {
    const claimUrl = decodeSetupToken(setupToken);
    const response = await this.fetchImpl(claimUrl, {
      method: 'POST',
      headers: { 'Content-Length': '0' },
    });

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error(
          'SimpleFIN setup token was rejected. It may already be claimed; revoke it in SimpleFIN Bridge and generate a new token.',
        );
      }
      throw new Error(
        `SimpleFIN claim failed: HTTP ${response.status} ${response.statusText}`,
      );
    }

    const accessUrl = (await response.text()).trim();
    assertHttpsUrl(accessUrl, 'SimpleFIN access URL');
    return accessUrl;
  }

  async getAccounts(
    options: SimpleFinAccountsOptions,
  ): Promise<SimpleFinAccountSet> {
    const { url, authorization } = buildAccountsRequest(options);
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: authorization,
      },
    });

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error(
          'SimpleFIN access URL was rejected. Check SIMPLEFIN_ACCESS_URL or revoke and reconnect the app in SimpleFIN Bridge.',
        );
      }
      throw new Error(
        `SimpleFIN accounts request failed: HTTP ${response.status} ${response.statusText}`,
      );
    }

    const data = (await response.json()) as SimpleFinAccountSet;
    const errors = normalizeSimpleFinErrors(data);
    if (errors.length > 0) {
      throw new Error(`SimpleFIN returned errors: ${errors.join('; ')}`);
    }

    if (!Array.isArray(data.accounts)) {
      throw new Error('SimpleFIN response does not contain accounts array.');
    }

    return data;
  }
}

export function decodeSetupToken(setupToken: string): string {
  const claimUrl = Buffer.from(setupToken.trim(), 'base64').toString('utf8');
  assertHttpsUrl(claimUrl, 'SimpleFIN claim URL');
  return claimUrl;
}

export function buildAccountsRequest(options: SimpleFinAccountsOptions): {
  url: string;
  authorization: string;
} {
  const accessUrl = new URL(options.accessUrl);
  assertHttpsUrl(accessUrl.toString(), 'SimpleFIN access URL');

  const username = decodeURIComponent(accessUrl.username);
  const password = decodeURIComponent(accessUrl.password);
  if (!username || !password) {
    throw new Error('SimpleFIN access URL must include Basic Auth credentials.');
  }

  const requestUrl = new URL(accessUrl.toString());
  requestUrl.username = '';
  requestUrl.password = '';
  requestUrl.pathname = joinUrlPath(requestUrl.pathname, 'accounts');
  requestUrl.search = '';
  requestUrl.searchParams.set('version', '2');

  if (options.startDate) {
    requestUrl.searchParams.set('start-date', toUnixSeconds(options.startDate));
  }

  if (options.endDate) {
    requestUrl.searchParams.set('end-date', toUnixSeconds(options.endDate));
  }

  if (options.includePending) {
    requestUrl.searchParams.set('pending', '1');
  }

  for (const accountId of options.accountIds ?? []) {
    requestUrl.searchParams.append('account', accountId);
  }

  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString(
    'base64',
  )}`;

  return { url: requestUrl.toString(), authorization };
}

export function simpleFinAccountKey(account: {
  conn_id: string;
  id: string;
}): string {
  return `${account.conn_id}:${account.id}`;
}

export function convertSimpleFinTransactions(
  account: SimpleFinAccount,
  options: { includePending?: boolean } = {},
): BankTransaction[] {
  if (account.currency !== 'USD') {
    throw new Error(
      `SimpleFIN account "${account.name}" uses unsupported currency: ${account.currency}`,
    );
  }

  return (account.transactions ?? [])
    .filter((transaction) => options.includePending || !transaction.pending)
    .map(convertSimpleFinTransaction);
}

export function convertSimpleFinTransaction(
  transaction: SimpleFinTransaction,
): BankTransaction {
  const timestamp = transaction.posted || transaction.transacted_at;
  if (!timestamp) {
    throw new Error(
      `SimpleFIN transaction "${transaction.id}" has no posted or transacted_at timestamp.`,
    );
  }

  const amount = Number(transaction.amount);
  if (!Number.isFinite(amount) || amount === 0) {
    throw new Error(
      `SimpleFIN transaction "${transaction.id}" has invalid amount: ${transaction.amount}`,
    );
  }

  return {
    date: dateToZenmoneyTextFormat(new Date(timestamp * 1000)),
    amount,
    comment: transaction.description,
  };
}

function normalizeSimpleFinErrors(data: SimpleFinAccountSet): string[] {
  const errlist = data.errlist ?? [];
  const structuredErrors = errlist.map((error) => {
    const message = error.msg ?? error.message ?? error.code;
    return [error.code, message].filter(Boolean).join(': ');
  });

  return [...structuredErrors, ...(data.errors ?? [])];
}

function assertHttpsUrl(value: string, label: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }

  if (url.protocol !== 'https:') {
    throw new Error(`${label} must use HTTPS.`);
  }
}

function joinUrlPath(basePath: string, childPath: string): string {
  return `${basePath.replace(/\/+$/, '')}/${childPath}`;
}

function toUnixSeconds(date: Date): string {
  return Math.floor(date.getTime() / 1000).toString();
}
