import fs from 'fs';
import type Zenmoney from '../Zenmoney.ts'
import { convertBankTransaction, createDebtTransaction, convertAccountToUpdate } from './converter.ts'
import { logger } from './Logger.ts';
import type { TransactionUpdateType, Account } from './typing.ts'

type JSONTransaction = {
	type: 'expense' | 'debt';
	date: string;
	amount: number;
	cashback: number;
	comment: string;
	account: string;
	debtPayee?: string;
	category?: string;
}

export class CreateFromJSON {
	zen: Zenmoney;

	constructor(zen: Zenmoney) {
		this.zen = zen;
	}

	async start() {
		const data = await this.readFile('transactionToAdd.json');
		if (data.length == 0) {
			logger.error('No data to create transactions from');
			return;
		}
		await this.create(data as JSONTransaction[]);
	}

	async readFile(path: string) {
		try {
			const json = await fs.promises.readFile(path, 'utf8');
			return JSON.parse(json);
		} catch (error) {
			logger.error('Error reading file:', error);
			return [];
		}
	}

	async create(array: JSONTransaction[]) {
		let transactionsForAdd: TransactionUpdateType[] = [];
		let accountsToUpdate: Account[] = [];

		let tags = this.zen.getTags();

		for (const tx of array) {
			let account = this.zen.getAccounts({ title: tx.account })[0];
			if (!account) {
				throw new Error(`Account not found: ${tx.account}`);
			}

			if (tx.type === 'expense') {
				let tagIds: string[] = [];
				if (!!tx.category) {
					let tagId = tags.find(t => t.title === tx.category);
					if (!!tagId) {
						tagIds.push(tagId.id);
					} else {
						throw new Error(`Category not found: ${tx.category}`);
					}
				}

				let expense = convertBankTransaction(
					{
						date: tx.date,
						amount: tx.amount,
						comment: tx.comment
					},
					account.user,
					tagIds,
					account.id
				);
				transactionsForAdd.push(expense);
				if (!accountsToUpdate.find(a => a.id === account.id)) {
					accountsToUpdate.push(account);
				}
			} else if (tx.type === 'debt') {
				if (!tx.debtPayee) {
					throw new Error(`debtPayee is required for debt transactions`);
				}

				let debtAccount = this.zen.getAccounts({ type: 'debt' })[0];
				if (!debtAccount) {
					throw new Error("Debt account not found");
				}

				let merchant = this.zen.getMerchant(tx.debtPayee);
				if (!merchant) {
					throw new Error(`Merchant not found: ${tx.debtPayee}`);
				}

				let debt = createDebtTransaction(
					debtAccount,
					account,
					tx.amount,
					tx.date,
					tx.comment,
					merchant
				);
				transactionsForAdd.push(debt);

				if (!accountsToUpdate.find(a => a.id === account.id)) {
					accountsToUpdate.push(account);
				}
				if (!accountsToUpdate.find(a => a.id === debtAccount.id)) {
					accountsToUpdate.push(debtAccount);
				}
			}
		}

		if (transactionsForAdd.length == 0) {
			logger.log('No transactions to add');
			return;
		}
		logger.log('Adding transactions to Zenmoney...');
		await this.zen.syncDiff({
			transactions: transactionsForAdd,
			accounts: convertAccountToUpdate(accountsToUpdate),
		});
		logger.log('Transactions added to Zenmoney');
	}
}
