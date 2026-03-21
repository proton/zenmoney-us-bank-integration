import inquirer from 'inquirer';
import { convertQifToZenmoney, convertBankTransaction, convertAccountToUpdate } from './converter.ts';
import { parseFile } from './qif2json.ts';
import type Zenmoney from '../Zenmoney.ts';
import { logger, debugStringForBankTransaction, debugStringForTransaction } from './Logger.ts';
import { type Account, type BankTransaction } from './typing.ts';
import { compareForBank } from './comparing.ts';
import { createDateWithoutTimeZone } from './date.ts';

export class CompareTransactionsWithBank {
	async compare(zen: Zenmoney, accountId: string, filePath: string) {

		let account = zen.getAccount(accountId);

		if (!account) {
			throw new Error('Account not found');
		}

		let bankTransactions = await this.loadTransactions(filePath, account);

		if (bankTransactions.length === 0) {
			throw new Error('No bank transactions found');
		}

		bankTransactions.sort((a, b) => {
			return +new Date(b.date) - +new Date(a.date);
		});
		let startDateText = bankTransactions[bankTransactions.length - 1].date;
		let endDateText = bankTransactions[0].date;

		let maxDaysDiff = 3;
		let startDate = createDateWithoutTimeZone(startDateText);
		// startDate.setUTCDate(startDate.getUTCDate() - maxDaysDiff);
		let endDate = createDateWithoutTimeZone(endDateText);
		// endDate.setUTCDate(endDate.getUTCDate() + maxDaysDiff);

		let zenTransactions = zen.getTransactions({
			startDate,
			endDate,
			bankAccountId: accountId,
		});

		const { missingInZenmoney, extraInZenmoney } = compareForBank(
			zenTransactions,
			bankTransactions,
			accountId,
			maxDaysDiff
		);

		if (missingInZenmoney.length) {
			logger.debug(
				'Missing in Zenmoney (should be imported):\n',
				missingInZenmoney.map(debugStringForBankTransaction)
					.join('\n')
			);
		}

		if (extraInZenmoney.length) {
			logger.debug(
				'Extra in Zenmoney (not in bank):\n',
				extraInZenmoney
					.map(el => debugStringForTransaction(el))
					.join('\n')
			);
		}

		if (missingInZenmoney.length === 0) {
			console.log('No missing transactions to add to Zenmoney.');
			return;
		}

		const shouldAddTransactions = await this.askUserToAddTransactions();
		if (!shouldAddTransactions) {
			logger.log('Skipping adding transactions to Zenmoney.');
			return;
		}

		let transactions = missingInZenmoney.map(tx => convertBankTransaction(tx, account.user, [], account.id));

		await zen.syncDiff({
			transactions: transactions,
			accounts: convertAccountToUpdate([account]),
		});

		logger.log('Transactions added to Zenmoney.');
	}

	async askUserToAddTransactions(): Promise<boolean> {
		const { choice } = await inquirer.prompt([{
			type: 'list',
			name: 'choice',
			message: 'Do you want to add these transactions to Zenmoney? (y/n): ',
			choices: ['yes', 'no'],
		}]);

		return choice === 'yes';
	}

	async loadTransactions(filePath: string, account: Account): Promise<BankTransaction[]> {
		let ext = filePath.split('.').pop()?.toLowerCase();
		let transactions: BankTransaction[] = [];
		switch (ext) {
			case 'csv':
				const { parseCSVToBankTx } = await import('./csvParser.ts');
				let title = account.title.toLowerCase();
				let banksForInvdertSign = ['amex', 'american express', 'discover', 'city'];
				let invertSign = banksForInvdertSign.some(bank => title.includes(bank));
				transactions = await parseCSVToBankTx(filePath, invertSign);
				break;
			case 'qif':
				transactions = await this.parseQifFile(filePath);
				break;
			default:
				throw new Error(`Unsupported file extension: ${ext}`);
		}

		let skipTxWithComments = [
			'Account Hold for Open Authorization',
			'Reversal of General Account Hold',
		];

		transactions = transactions.filter(tx => {
			if (tx.comment) {
				return !skipTxWithComments.some(skipComment => tx.comment.includes(skipComment));
			}
			return true;
		});
		return transactions;
	}

	async parseQifFile(filePath: string): Promise<BankTransaction[]> {
		let result = await parseFile(filePath, { dateFormat: 'us' });
		let bankTransactions = convertQifToZenmoney(result);
		return bankTransactions;
	}
}
