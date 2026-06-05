import Zenmoney from './zenmoney.ts';
import inquirer from 'inquirer';
import fs from 'fs';
import { logger } from './utils/logger.ts';
import { CompareTransactionsWithBank } from './utils/compare-transactions-with-bank.ts';
import { CompareTwoUserAccounts } from './utils/compare-two-user-accounts.ts';
import { CreateFromJSON } from './utils/create-from-json.ts';
import { normalizePath } from './utils/path.ts';
import { SyncSimpleFin } from './utils/sync-simplefin.ts';
import { dryRunPrefix, isDryRun } from './utils/dry-run.ts';

class Main {
  private zenmoney: Zenmoney;

  constructor() {
    const username = process.env.ZEN_USER;
    const password = process.env.ZEN_PWD;

    if (!username || !password) {
      throw new Error('Username and password are required');
    }

    this.zenmoney = new Zenmoney(username, password);
  }

  async setup() {
    if (isDryRun()) {
      logger.log(
        `${dryRunPrefix()} enabled. ZenMoney update payloads will not be sent.`,
      );
    }

    if (!this.zenmoney.canSkipLogin()) {
      await this.login();
    }
    await this.syncChanges();
    await this.showMenu();
  }

  async login() {
    logger.log('Start Login');
    await this.zenmoney.login();
    logger.log('Login successful');
  }

  async syncChanges() {
    logger.log('Downloading data from Zenmoney');
    await this.zenmoney.syncDiff();
    logger.log('Data downloaded successfully');
  }

  async syncFromFile() {
    let { filePath } = await inquirer.prompt([
      {
        type: 'input',
        name: 'filePath',
        message: 'Drag and drop the file with bank transactions:',
        validate(input) {
          let path = input.trim();
          const errorMessage = 'Please enter a valid file path.';

          if (!path) {
            return errorMessage;
          }

          path = normalizePath(path);

          return fs.existsSync(path) ? true : errorMessage;
        },
      },
    ]);

    filePath = normalizePath(filePath);

    const accounts = await this.zenmoney.getAccounts({
      archive: false,
      inBalance: true,
    });

    const { choice } = await inquirer.prompt([
      {
        type: 'list',
        name: 'choice',
        message: 'Select an account:',
        choices: accounts.map((account) => account.title),
        pageSize: 10,
      },
    ]);

    const account = accounts.find((account) => account.title === choice);

    if (!account) {
      logger.error('Account not found');
      return;
    }

    try {
      await new CompareTransactionsWithBank().compare(
        this.zenmoney,
        account.id,
        filePath,
      );
    } catch (error) {
      logger.error('Error comparing transactions with bank:', error);
    }
  }

  async syncWithAnotherUser() {
    const compare = new CompareTwoUserAccounts(this.zenmoney);
    await compare.setup();
  }

  async createFromJson() {
    const create = new CreateFromJSON(this.zenmoney);
    try {
      await create.start();
    } catch (error) {
      logger.error('Error creating transactions from JSON:', error);
    }
  }

  async syncWithSimpleFin() {
    const simpleFinSync = new SyncSimpleFin(this.zenmoney);
    try {
      await simpleFinSync.start();
    } catch (error) {
      logger.error('Error syncing transactions from SimpleFIN:', error);
    }
  }

  async showMenu() {
    const { action } = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: 'What would you like to do?',
        choices: [
          {
            name: '🔄 Sync/download latest data from Zenmoney',
            value: 'syncChanges',
          },
          {
            name: '🏦 Import transactions from a bank file',
            value: 'syncFromFile',
          },
          {
            name: '👥 Compare and sync with another user',
            value: 'syncWithAnotherUser',
          },
          {
            name: '🔗 Sync transactions from SimpleFIN',
            value: 'syncWithSimpleFin',
          },
          { name: '📋 Create transactions from JSON', value: 'createFromJson' },
          { name: 'Exit', value: 'exit' },
        ],
      },
    ]);

    switch (action) {
      case 'syncChanges':
        await this.syncChanges();
        await this.showMenu();
        break;
      case 'syncFromFile':
        await this.syncFromFile();
        await this.showMenu();
        break;
      case 'syncWithAnotherUser':
        await this.syncWithAnotherUser();
        await this.showMenu();
        break;
      case 'syncWithSimpleFin':
        await this.syncWithSimpleFin();
        await this.showMenu();
        break;
      case 'createFromJson':
        await this.createFromJson();
        await this.showMenu();
        break;
      default:
        logger.log('Goodbye!');
        process.exit(0);
    }
  }
}

const main = new Main();
main.setup().catch((err) => {
  logger.error('Fatal error:', err);
  process.exit(1);
});
