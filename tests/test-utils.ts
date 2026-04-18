import {
  type CategoryTag,
  type Merchant,
  type Account,
  type BankTransaction,
  type DiffUpdateData,
  type StorageFilter,
  type Transaction,
} from '../src/utils/typing.ts';
import { randomUUID } from 'crypto';

export function createZenTransactionStub(
  id: string,
  date: string,
  amount: number,
  accountId: string,
  comment: string = '',
): Transaction {
  const created = Math.round(new Date().getTime() / 1000);
  const offset = Math.floor(Math.random() * (14 - 5 + 1)) + 5;
  const tagID = randomUUID();
  const isIncome = amount > 0;
  const transactionAmount = Math.abs(amount);
  return {
    id: id,
    user: 1,
    date: date,
    income: isIncome ? transactionAmount : 0,
    outcome: isIncome ? 0 : transactionAmount,
    changed: created + offset,
    incomeInstrument: 1,
    outcomeInstrument: 1,
    created: created,
    originalPayee: null,
    deleted: false,
    viewed: true,
    hold: null,
    qrCode: null,
    source: null,
    incomeAccount: accountId,
    outcomeAccount: accountId,
    tag: [tagID],
    comment: comment,
    payee: null,
    opIncome: null,
    opOutcome: null,
    opIncomeInstrument: null,
    opOutcomeInstrument: null,
    latitude: null,
    longitude: null,
    merchant: null,
    incomeBankID: null,
    outcomeBankID: null,
    reminderMarker: null,
  };
}

export function createZenTransferOrDebtStub(
  id: string,
  date: string,
  amount: number,
  outcomeAccountId: string,
  incomeAccountId: string,
  comment: string = '',
): Transaction {
  const created = Math.round(new Date().getTime() / 1000);
  const offset = Math.floor(Math.random() * (14 - 5 + 1)) + 5;
  const transactionAmount = Math.abs(amount);
  return {
    id: id,
    user: 1,
    date: date,
    income: transactionAmount,
    outcome: transactionAmount,
    changed: created + offset,
    incomeInstrument: 1,
    outcomeInstrument: 1,
    created: created,
    originalPayee: null,
    deleted: false,
    viewed: true,
    hold: null,
    qrCode: null,
    source: null,
    incomeAccount: incomeAccountId,
    outcomeAccount: outcomeAccountId,
    tag: null,
    comment: comment,
    payee: null,
    opIncome: null,
    opOutcome: null,
    opIncomeInstrument: null,
    opOutcomeInstrument: null,
    latitude: null,
    longitude: null,
    merchant: null,
    incomeBankID: null,
    outcomeBankID: null,
    reminderMarker: null,
  };
}

export function createBankTransactionStub(
  date: string,
  amount: number,
  comment: string = '',
): BankTransaction {
  return {
    date,
    amount,
    comment,
  };
}

export function createAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: overrides.id ?? 'account-id',
    user: overrides.user ?? 1,
    instrument: overrides.instrument ?? 840,
    type: overrides.type ?? 'checking',
    role: overrides.role ?? null,
    private: overrides.private ?? false,
    savings: overrides.savings ?? false,
    title: overrides.title ?? 'Account',
    inBalance: overrides.inBalance ?? true,
    creditLimit: overrides.creditLimit ?? 0,
    startBalance: overrides.startBalance ?? 0,
    balance: overrides.balance ?? 0,
    company: overrides.company ?? null,
    archive: overrides.archive ?? false,
    enableCorrection: overrides.enableCorrection ?? false,
    balanceCorrectionType: overrides.balanceCorrectionType ?? 'request',
    startDate: overrides.startDate ?? null,
    capitalization: overrides.capitalization ?? null,
    percent: overrides.percent ?? null,
    changed: overrides.changed ?? 0,
    syncID: overrides.syncID ?? null,
    enableSMS: overrides.enableSMS ?? false,
    endDateOffset: overrides.endDateOffset ?? null,
    endDateOffsetInterval: overrides.endDateOffsetInterval ?? null,
    payoffStep: overrides.payoffStep ?? null,
    payoffInterval: overrides.payoffInterval ?? null,
  };
}

export type ZenmoneyClient = {
  getAccounts: (filter?: { type?: string; title?: string }) => Account[];
  getAccount: (id: string) => Account | null;
  getTransactions: (filter: StorageFilter) => Transaction[];
  getMerchant: (title: string) => Merchant | null;
  getTags: () => CategoryTag[];
  syncDiff: (payload?: DiffUpdateData) => Promise<void>;
};

export function createMerchant(overrides: Partial<Merchant> = {}): Merchant {
  return {
    id: overrides.id ?? 'merchant-id',
    user: overrides.user ?? 1,
    title: overrides.title ?? 'Merchant',
  };
}

export function createTag(overrides: Partial<CategoryTag> = {}): CategoryTag {
  return {
    id: overrides.id ?? 'tag-id',
    title: overrides.title ?? 'Category',
    parent: overrides.parent ?? null,
  };
}

export function createFakeZenmoneyClient(
  options: {
    accounts?: Account[];
    accountById?: Record<string, Account>;
    merchant?: Merchant | null;
    tags?: CategoryTag[];
    transactions?: Transaction[];
    onGetTransactions?: (filter: StorageFilter) => void;
    syncDiff?: (payload?: DiffUpdateData) => Promise<void>;
  } = {},
): ZenmoneyClient {
  const accounts = options.accounts ?? [];
  const accountById = options.accountById ?? {};
  const merchant = options.merchant ?? null;
  const tags = options.tags ?? [];
  const transactions = options.transactions ?? [];

  return {
    getAccounts(filter = {}) {
      return accounts.filter((account) => {
        if (filter.type && account.type !== filter.type) return false;
        if (filter.title && !account.title.includes(filter.title)) return false;
        return true;
      });
    },
    getAccount(id) {
      return (
        accountById[id] ?? accounts.find((account) => account.id === id) ?? null
      );
    },
    getTransactions(filter) {
      options.onGetTransactions?.(filter);
      return transactions.filter((transaction) => {
        if (filter.startDate && new Date(transaction.date) < filter.startDate) {
          return false;
        }
        if (filter.endDate && new Date(transaction.date) > filter.endDate) {
          return false;
        }
        if (
          filter.payee &&
          transaction.payee !== null &&
          transaction.payee !== filter.payee
        ) {
          return false;
        }
        if (
          filter.merchant &&
          transaction.merchant !== null &&
          transaction.merchant !== filter.merchant
        ) {
          return false;
        }
        if (
          filter.bankAccountId &&
          transaction.incomeAccount !== filter.bankAccountId &&
          transaction.outcomeAccount !== filter.bankAccountId
        ) {
          return false;
        }
        return true;
      });
    },
    getMerchant(title) {
      return merchant?.title === title ? merchant : null;
    },
    getTags() {
      return tags;
    },
    async syncDiff(payload) {
      await options.syncDiff?.(payload);
    },
  };
}
