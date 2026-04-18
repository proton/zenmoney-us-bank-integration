import { createDateWithoutTimeZone, daysDiff } from './date.ts';
import type { BankTransaction, Transaction } from './typing.ts';

export type BankComparisonResult = {
  missingInZenmoney: BankTransaction[];
  extraInZenmoney: Transaction[];
};

export function compareForBank(
  zenTransactions: Transaction[],
  bankTransactions: BankTransaction[],
  relativeToAccountId: string,
  maxDaysDiff: number = 3,
): BankComparisonResult {
  const zenByAmount = new Map<number, Transaction[]>();
  const zenAmountById = new Map<string, number>();
  for (const tx of zenTransactions) {
    const amount = extractZenTransactionAmount(tx, relativeToAccountId);
    zenAmountById.set(tx.id, amount);
    const arr = zenByAmount.get(amount) ?? [];
    arr.push(tx);
    zenByAmount.set(amount, arr);
  }

  // Prepare matched trackers
  const matchedZen = new Map<string, Transaction>();
  const missingInZenmoney: BankTransaction[] = [];

  // Match bank → Zenmoney
  for (const bankTx of bankTransactions) {
    const candidates = zenByAmount.get(bankTx.amount) ?? [];
    const viable = candidates
      .filter((z) => !matchedZen.has(z.id))
      .map((z) => ({
        tx: z,
        diff: daysDiff(
          createDateWithoutTimeZone(z.date),
          createDateWithoutTimeZone(bankTx.date),
        ),
      }))
      .filter((o) => o.diff <= maxDaysDiff)
      .sort((a, b) => a.diff - b.diff);

    if (viable.length > 0) {
      matchedZen.set(viable[0].tx.id, viable[0].tx);
      continue;
    }

    const mergedMatch = findMergedZenMatch(
      zenTransactions,
      matchedZen,
      zenAmountById,
      bankTx,
    );

    if (mergedMatch.length > 0) {
      for (const tx of mergedMatch) {
        matchedZen.set(tx.id, tx);
      }
    } else {
      missingInZenmoney.push(bankTx);
    }
  }

  // Any Zenmoney tx not matched is extra
  const extraInZenmoney = zenTransactions.filter((z) => !matchedZen.has(z.id));

  return { missingInZenmoney, extraInZenmoney };
}

export function extractZenTransactionAmount(
  tx: Transaction,
  relativeToAccountId: string,
): number {
  if (tx.incomeAccount != tx.outcomeAccount) {
    // for transfer and debts
    const amount =
      tx.incomeAccount === relativeToAccountId ? tx.income : -tx.outcome;
    return amount;
  }
  // for outcome and income transactions
  const amount = tx.income - tx.outcome;
  return amount;
}

function findMergedZenMatch(
  zenTransactions: Transaction[],
  matchedZen: Map<string, Transaction>,
  zenAmountById: Map<string, number>,
  bankTx: BankTransaction,
): Transaction[] {
  const bankAmountInCents = toMoneyCents(bankTx.amount);
  const bankTotalInCents = Math.abs(bankAmountInCents);
  const candidatesByTotal = new Map<number, Transaction[]>();

  for (const tx of zenTransactions) {
    if (matchedZen.has(tx.id) || tx.date !== bankTx.date) {
      continue;
    }

    const parsedTotal = parseLeadingCommentAmount(tx.comment);
    if (parsedTotal === null || parsedTotal !== bankTotalInCents) {
      continue;
    }

    const existing = candidatesByTotal.get(parsedTotal) ?? [];
    existing.push(tx);
    candidatesByTotal.set(parsedTotal, existing);
  }

  for (const group of candidatesByTotal.values()) {
    const subset = findTransactionsSubset(
      group,
      zenAmountById,
      bankAmountInCents,
    );
    if (subset.length >= 2) {
      return subset;
    }
  }

  return [];
}

function findTransactionsSubset(
  candidates: Transaction[],
  zenAmountById: Map<string, number>,
  targetAmountInCents: number,
): Transaction[] {
  const amounts = candidates.map((tx) => ({
    tx,
    amountInCents: toMoneyCents(zenAmountById.get(tx.id) ?? 0),
  }));

  return backtrackTransactionSubset(amounts, targetAmountInCents, 0, [], 0);
}

function backtrackTransactionSubset(
  candidates: { tx: Transaction; amountInCents: number }[],
  targetAmountInCents: number,
  startIndex: number,
  current: Transaction[],
  currentSumInCents: number,
): Transaction[] {
  if (current.length >= 2 && currentSumInCents === targetAmountInCents) {
    return [...current];
  }

  if (startIndex >= candidates.length) {
    return [];
  }

  for (let index = startIndex; index < candidates.length; index++) {
    current.push(candidates[index].tx);
    const result = backtrackTransactionSubset(
      candidates,
      targetAmountInCents,
      index + 1,
      current,
      currentSumInCents + candidates[index].amountInCents,
    );
    current.pop();

    if (result.length > 0) {
      return result;
    }
  }

  return [];
}

function parseLeadingCommentAmount(comment: string | null): number | null {
  if (!comment) {
    return null;
  }

  const match = comment.match(/^\s*\$?\s*(-?\d+(?:\.\d+)?)/);
  if (!match) {
    return null;
  }

  return toMoneyCents(Number(match[1]));
}

function toMoneyCents(amount: number): number {
  return Math.round(amount * 100);
}
