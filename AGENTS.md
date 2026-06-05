# AGENTS.md

## Project Overview

This repository is a small Node.js/TypeScript CLI for syncing and reconciling
US bank transactions with ZenMoney.

- Entry point: `src/main.ts`
- ZenMoney API wrapper: `src/Zenmoney.ts`
- Local data cache: `src/utils/Storage.ts`, stored under `zenmoney-content/<username>`
- Bank import/parsing: `src/utils/qif2json.ts`, `src/utils/csv-parser.ts`, `src/utils/converter.ts`
- SimpleFIN sync: `src/utils/simplefin.ts`, `src/utils/sync-simplefin.ts`
- Reconciliation logic: `src/utils/comparing.ts`,
  `src/utils/compare-transactions-with-bank.ts`,
  `src/utils/compare-two-user-accounts.ts`
- Tests and fixtures: `tests/` and `tests/data/`

The CLI runs `.ts` files directly with Node's type stripping. There is no
compile output by default.

## Commands

- Install dependencies: `npm install`
- Run all tests: `npm test`
- Run one test file:
  `node --experimental-transform-types --test tests/<name>.test.ts`
- Lint: `npm run lint`
- Format check: `npm run format:check`
- Format source and tests: `npm run format`
- Start the interactive CLI: `npm start`
- Preview update flows without sending ZenMoney changes: `DRY_RUN=true npm start`

Use `npm test` for parser, converter, storage, and comparison changes. Use
`npm run lint` when touching TypeScript broadly or changing imports.

## Runtime And Environment

- Requires Node.js `v22.17` or newer.
- Runtime command is `node --experimental-transform-types`.
- `tsconfig.json` has `erasableSyntaxOnly: true`; avoid TypeScript syntax that
  requires transpilation or emitted runtime constructs.
- The package is ESM (`"type": "module"`).
- Keep explicit `.ts` extensions in relative imports.
- Be careful with filename casing in imports. Some existing files use capitalized
  names, while some imports are lowercase; case-sensitive filesystems can fail.

Credentials are read from `ZEN_USER` and `ZEN_PWD`, usually through `.env`.
Do not commit real credentials, downloaded ZenMoney content, or generated logs.
The ignored local data directory is `zenmoney-content/`.

SimpleFIN uses `SIMPLEFIN_ACCESS_URL` for normal syncs. That URL embeds Basic
Auth credentials and must be treated like a password. `SIMPLEFIN_SETUP_TOKEN` is
only a one-time fallback for claiming an access URL.

`DRY_RUN=true` prevents ZenMoney update payloads from being sent. It does not
prevent startup login/diff download or local cache reads/writes from read-only
sync calls.

## Coding Style

- Use two spaces, single quotes, and the existing Prettier/ESLint setup.
- Prefer small, focused functions that match the current utility-file style.
- Use Node built-ins and existing helpers before adding dependencies.
- Keep tests based on `node:test` and `node:assert/strict`.
- Preserve the current transaction/date semantics unless the change explicitly
  asks for a behavior change.
- New flows that would create or update ZenMoney data must respect
  `DRY_RUN=true`; prefer routing writes through `Zenmoney.syncDiff`.
- For money comparison, prefer integer cents or existing helper logic over raw
  floating-point equality in new matching code.

## Domain Notes

- Bank file imports currently support QIF and CSV.
- SimpleFIN imports fetch `/accounts?version=2`, convert account transactions
  into `BankTransaction[]`, and reuse the existing `compareForBank` flow.
- SimpleFIN account mappings are saved in
  `zenmoney-content/<username>/simplefin-map.json` using keys formatted as
  `<conn_id>:<account.id>`.
- SimpleFIN pending transactions are skipped by default; only include them when
  explicitly requested.
- SimpleFIN Bridge requests should use windows of 90 days or less.
- Only USD SimpleFIN accounts are supported for import right now.
- CSV parsing infers date, description/name/payee, and amount/debit columns.
- Some bank CSV exports need sign inversion based on the ZenMoney account title
  (`amex`, `american express`, `discover`, `city`, `apple`).
- Transaction matching compares amounts and allows a small date window; the
  default maximum date difference is 3 days.
- Split ZenMoney transactions can match one bank transaction when comments begin
  with the total amount.
- Storage methods read and write JSON files under `zenmoney-content/<username>`.
  Tests create their own temporary user directory through the same Storage path.

## Safety

- Do not run `npm start` or call real ZenMoney sync flows unless the task
  explicitly requires interacting with the real account/API.
- Do not commit or persist `SIMPLEFIN_ACCESS_URL` outside `.env`; it contains
  read-only financial-data credentials. The only intentional display is the
  one-time claim result that tells the user what to add to `.env`.
- Do not store `SIMPLEFIN_SETUP_TOKEN` after it has been claimed.
- Keep normal tests offline and deterministic.
- Do not modify fixture files in `tests/data/` unless the parser behavior or
  expected bank format intentionally changes.
- If adding a supported bank format, include a fixture and a parser test that
  documents sign conventions and date/amount parsing.
- If changing SimpleFIN parsing or request construction, update
  `tests/simplefin.test.ts` and keep network calls mocked.
