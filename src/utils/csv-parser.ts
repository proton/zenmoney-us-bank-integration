import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type { BankTransaction } from './typing.ts';
import { toISODateString } from './date.ts';

export async function parseCSVToBankTx(
  filePath: string,
  invertSign: boolean = false,
): Promise<BankTransaction[]> {
  const inStream = createReadStream(filePath);
  const rl = createInterface({ input: inStream, crlfDelay: Infinity });

  const results: BankTransaction[] = [];
  let idxDate: number = -1,
    idxDesc: number = -1,
    idxAmt: number = -1;
  let first = true;

  for await (const line of rl) {
    if (first) {
      const result = findColumnsIndex(line);
      idxDate = result.idxDate;
      idxDesc = result.idxDesc;
      idxAmt = result.idxAmt;
      const missing = [];
      if (idxDate < 0) missing.push('Date');
      if (idxAmt < 0) missing.push('Amount');
      if (missing.length) {
        throw new Error(`Missing required column(s): ${missing.join(', ')}`);
      }

      first = false;
      continue;
    }
    try {
      const cols = splitCSVLine(line);
      const localDate = cols[idxDate];
      const date = toISODateString(localDate);
      const comment = idxDesc >= 0 ? cols[idxDesc] : '';
      let amount = parseAmount(cols[idxAmt]);
      if (invertSign) {
        amount *= -1;
      }
      results.push({ date, comment, amount });
    } catch (e) {
      console.warn(
        `Skipping line due to parse error: ${line}\nError: ${(e as Error).message}`,
      );
    }
  }

  return results;
}

function findColumnsIndex(line: string): {
  idxDate: number;
  idxDesc: number;
  idxAmt: number;
} {
  const cols = line.split(',').map((c) => c.trim());
  const findColIdx = (needle: string) => {
    return cols.findIndex((col) => {
      return col.trim().toLowerCase().includes(needle);
    });
  };
  const idxDate = findColIdx('date');
  const descColumnNames = ['description', 'name', 'payee'];
  let idxDesc = -1;
  for (const colName of descColumnNames) {
    idxDesc = findColIdx(colName);
    if (idxDesc >= 0) break;
  }
  const amountColumnNames = ['amount', 'debit'];
  let idxAmt = -1;
  for (const colName of amountColumnNames) {
    idxAmt = findColIdx(colName);
    if (idxAmt >= 0) break;
  }
  return { idxDate, idxDesc, idxAmt };
}

export function splitCSVLine(line: string): string[] {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && line[i + 1] === '"') {
      // escaped quote
      cur += '"';
      i++;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += char;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseAmount(amountStr: string): number {
  if (!amountStr || amountStr.trim() === '') {
    throw new Error(`Empty amount`);
    return 0;
  }
  // Remove any currency symbols and commas
  const cleaned = amountStr.replace(/[^0-9.-]/g, '');
  const amount = parseFloat(cleaned);
  if (Number.isNaN(amount) || amount === 0) {
    throw new Error(`Invalid amount: "${amountStr}"`);
  }
  return amount;
}
