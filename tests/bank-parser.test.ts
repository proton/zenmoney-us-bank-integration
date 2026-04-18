import { it, describe } from 'node:test';
import assert from 'node:assert/strict';

import { parseFile } from '../src/utils/qif2json.ts';
import { convertQifToZenmoney } from '../src/utils/converter.ts';
import { parseCSVToBankTx } from '../src/utils/csv-parser.ts';

describe('Bank file parser', () => {
  it('parse BofA file', async () => {
    const filePath = './tests/data/bofa.qif';
    const result = await parseFile(filePath, { dateFormat: 'us' });
    const bankTransactions = convertQifToZenmoney(result);
    const valid = [
      {
        date: '2025-08-01',
        amount: 10.7,
        comment: 'AMAZON MKTPLACE PMTS Amzn.com/billWA',
      },
      { date: '2025-07-15', amount: -1, comment: 'AT&T' },
      { date: '2025-07-15', amount: -1, comment: 'AT&T *PAYMENT' },
    ];

    assert.deepStrictEqual(bankTransactions, valid);
  });

  it('parse PayPal format ', async () => {
    const filePath = './tests/data/paypal.qif';
    const result = await parseFile(filePath, { dateFormat: 'us' });
    const bankTransactions = convertQifToZenmoney(result);
    const valid = [
      { date: '2025-06-01', amount: -250, comment: 'William, Website Payment' },
      { date: '2025-07-05', amount: 100, comment: 'William, Mobile Payment' },
      {
        date: '2025-07-06',
        amount: 9.01,
        comment: 'PayPal, Reversal of General Account Hold',
      },
      {
        date: '2025-07-06',
        amount: -9.01,
        comment: 'PUBLIX #1500, General Authorization',
      },
    ];
    assert.deepStrictEqual(bankTransactions, valid);
  });

  it('parse Amex format ', async () => {
    const filePath = './tests/data/amex.csv';
    const bankTransactions = await parseCSVToBankTx(filePath, true);
    const valid = [
      { date: '2025-07-05', comment: 'AplPay AT&T', amount: -5 },
      {
        date: '2025-07-05',
        comment: 'AUTOPAY PAYMENT - THANK YOU',
        amount: 10.01,
      },
    ];
    assert.deepStrictEqual(bankTransactions, valid);
  });

  it('parse SoFi format ', async () => {
    const filePath = './tests/data/sofi.csv';
    const bankTransactions = await parseCSVToBankTx(filePath);
    const valid = [
      { date: '2025-08-02', comment: 'FID BKG', amount: -1000 },
      {
        date: '2025-08-01',
        comment: 'BANK OF AMERICA, N.A.',
        amount: -100,
      },
      { date: '2025-07-30', comment: 'Interest earned', amount: 0.37 },
    ];
    assert.deepStrictEqual(bankTransactions, valid);
  });
});
