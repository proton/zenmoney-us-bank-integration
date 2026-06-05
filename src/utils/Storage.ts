import fs from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { logger } from './logger.ts';
import { createDateWithoutTimeZone } from './date.ts';
import type {
  Account,
  AccountFilter,
  CategoryTag,
  Merchant,
  SimpleFinAccountMapping,
  StorageFilter,
  Transaction,
  UserModel,
} from './typing.ts';

export default class Storage {
  username: string;
  diffFILE = 'diff.json';
  userFile = 'user.json';
  transactions = 'transactions.json';
  accounts = 'accounts.json';
  simpleFinMap = 'simplefin-map.json';
  logsFolder = 'logs';

  constructor(username: string) {
    this.username = username;
  }

  getUserDir() {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    return join(__dirname, '../..', 'zenmoney-content', this.username);
  }

  getLogsDir() {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    return join(
      __dirname,
      '../..',
      'zenmoney-content',
      this.username,
      this.logsFolder,
    );
  }

  checkDirectory(dir?: string) {
    const directory = dir || this.getUserDir();
    const isExist = fs.existsSync(directory);
    if (isExist) {
      return;
    }
    fs.mkdirSync(directory, { recursive: true });
  }

  getUser(): UserModel | null {
    const userFile = join(this.getUserDir(), this.userFile);
    if (!fs.existsSync(userFile)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(userFile, 'utf8'));
  }

  saveUser(data: UserModel) {
    this.checkDirectory();
    const userFile = join(this.getUserDir(), this.userFile);
    fs.writeFileSync(userFile, JSON.stringify(data, null, 2), 'utf8');
  }

  saveInitialDiff(data: unknown) {
    this.checkDirectory();
    const diffFile = join(this.getUserDir(), this.diffFILE);
    fs.writeFileSync(diffFile, JSON.stringify(data, null, 2), 'utf8');
  }

  sortTransactions(transactions: Transaction[]) {
    return transactions.sort((a, b) => {
      return +new Date(b.date) - +new Date(a.date);
    });
  }

  sortSavedTransactions() {
    const localPath = join(this.getUserDir(), this.transactions);
    if (!fs.existsSync(localPath)) {
      logger.error('Transactions file not found');
      return;
    }

    let existingTransactions: Transaction[] = [];

    try {
      existingTransactions = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    } catch (e) {
      logger.error('Failed to parse transactions:', e);
      return;
    }

    existingTransactions = this.sortTransactions(existingTransactions);
    fs.writeFileSync(
      localPath,
      JSON.stringify(existingTransactions, null, 2),
      'utf8',
    );
  }

  updateTransactions(transactions: Transaction[]) {
    this.checkDirectory();
    const localPath = join(this.getUserDir(), this.transactions);
    let existingTransactions: Transaction[] = [];

    const newTransactions: Transaction[] = [];
    const deletedTransactions: Transaction[] = [];

    transactions.forEach((item) => {
      if (item.deleted) {
        deletedTransactions.push(item);
      } else {
        newTransactions.push(item);
      }
    });

    if (!fs.existsSync(localPath)) {
      existingTransactions = this.sortTransactions(newTransactions);
      fs.writeFileSync(
        localPath,
        JSON.stringify(existingTransactions, null, 2),
        'utf8',
      );
      return;
    }

    try {
      existingTransactions = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    } catch (e) {
      console.error('Failed to parse transactions:', e);
      return;
    }

    for (const item of deletedTransactions) {
      const insertIdx = existingTransactions.findIndex(
        (el) => el.id === item.id,
      );
      if (insertIdx !== -1) {
        existingTransactions.splice(insertIdx, 1);
      }
    }

    for (const item of newTransactions) {
      const existingIdx = existingTransactions.findIndex(
        (tx) => tx.id === item.id,
      );
      if (existingIdx !== -1) {
        existingTransactions[existingIdx] = item;
      } else {
        let index = 0;
        const newDate = new Date(item.date);
        while (index < existingTransactions.length) {
          const existingItem = existingTransactions[index];
          const existingDate = new Date(existingItem.date);
          if (newDate >= existingDate) {
            break;
          }
          index++;
        }
        existingTransactions.splice(index, 0, item);
      }
    }

    fs.writeFileSync(
      localPath,
      JSON.stringify(existingTransactions, null, 2),
      'utf8',
    );
  }

  updateAccounts(accounts: Account[]) {
    const localPath = join(this.getUserDir(), this.accounts);
    let existingAccounts: Account[] = [];
    if (!fs.existsSync(localPath)) {
      existingAccounts = accounts;
      fs.writeFileSync(
        localPath,
        JSON.stringify(existingAccounts, null, 2),
        'utf8',
      );
      return;
    }

    try {
      existingAccounts = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    } catch (e) {
      console.error('Failed to parse accounts:', e);
      return;
    }

    const existingMap: { [key: string]: Account } = {};
    for (const acc of existingAccounts) {
      existingMap[acc.id] = acc;
    }
    for (const newAcc of accounts) {
      existingMap[newAcc.id] = newAcc;
    }
    const mergedAccounts = Object.values(existingMap);
    fs.writeFileSync(
      localPath,
      JSON.stringify(mergedAccounts, null, 2),
      'utf8',
    );
  }

  getAccount(id: string): Account | null {
    const localPath = join(this.getUserDir(), this.accounts);
    if (!fs.existsSync(localPath)) {
      logger.error('Accounts file not found');
      return null;
    }

    const accounts: Account[] = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    const result = accounts.find((account) => account.id === id);
    return result || null;
  }

  getAccounts(filter: AccountFilter = {}): Account[] {
    const localPath = join(this.getUserDir(), this.accounts);
    if (!fs.existsSync(localPath)) {
      logger.error('Accounts file not found');
      return [];
    }
    const accounts: Account[] = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    const title = filter.title?.trim().toLowerCase() || '';
    const archive = filter.archive ?? false;

    const result = accounts.filter((account) => {
      if (title && !account.title.toLowerCase().includes(title)) {
        return false;
      }

      if (filter.type && filter.type !== account.type) {
        return false;
      }

      if (
        typeof filter.inBalance === 'boolean' &&
        account.inBalance !== filter.inBalance
      ) {
        return false;
      }

      if (account.archive !== archive) {
        return false;
      }

      return true;
    });

    result.sort((a, b) => {
      return a.title.localeCompare(b.title);
    });

    return result;
  }

  getTransactions(filter: StorageFilter): Transaction[] {
    const localPath = join(this.getUserDir(), this.transactions);
    if (!fs.existsSync(localPath)) {
      logger.error('Transactions file not found');
      return [];
    }

    let transactions: Transaction[] = JSON.parse(
      fs.readFileSync(localPath, 'utf8'),
    );

    if (filter) {
      transactions = transactions.filter((item) => {
        if (filter.startDate) {
          const transactionDate = createDateWithoutTimeZone(item.date);
          if (filter.startDate > transactionDate) {
            return false;
          }
        }

        if (filter.endDate) {
          const transactionDate = createDateWithoutTimeZone(item.date);
          if (filter.endDate < transactionDate) {
            return false;
          }
        }

        if (filter.payee && filter.payee != item.payee) {
          return false;
        }

        if (filter.merchant && filter.merchant != item.merchant) {
          return false;
        }

        if (
          filter.bankAccountId &&
          filter.bankAccountId != item.incomeAccount &&
          filter.bankAccountId != item.outcomeAccount
        ) {
          return false;
        }

        return true;
      });
    }
    return transactions;
  }

  getMerchant(title: string): Merchant | null {
    const diffFile = join(this.getUserDir(), this.diffFILE);
    const data = JSON.parse(fs.readFileSync(diffFile, 'utf8'));
    const array = data.merchant || [];
    const found = array.find(
      (m: Merchant) => m.title.toLowerCase() === title.toLowerCase(),
    );
    return found || null;
  }

  getTags(): CategoryTag[] {
    const localPath = join(this.getUserDir(), this.diffFILE);
    if (!fs.existsSync(localPath)) {
      logger.error('Diff file not found');
      return [];
    }
    const data = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    const tags = data.tag || [];
    return tags;
  }

  getSimpleFinMappings(): SimpleFinAccountMapping {
    const localPath = join(this.getUserDir(), this.simpleFinMap);
    if (!fs.existsSync(localPath)) {
      return {};
    }

    return JSON.parse(fs.readFileSync(localPath, 'utf8'));
  }

  saveSimpleFinMappings(mapping: SimpleFinAccountMapping) {
    this.checkDirectory();
    const localPath = join(this.getUserDir(), this.simpleFinMap);
    fs.writeFileSync(localPath, JSON.stringify(mapping, null, 2), 'utf8');
  }

  saveLog(filename: string, content: object) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.checkDirectory(this.getLogsDir());

    const logFile = join(this.getLogsDir(), `${filename}-${timestamp}.json`);
    const str = JSON.stringify(content);
    fs.writeFileSync(logFile, str, 'utf8');
  }
}
