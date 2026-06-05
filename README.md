# Zenmoney US bank integration

Sync USA banks transactions with https://zenmoney.app/

<img src="./media/Zenmoney.png" height="400px">

# Requirement
- [NodeJS](https://nodejs.org/en) v22.17 or newer

## Usage

```bash
git clone https://github.com/AKosmachyov/zenmoney-us-bank-integration
cd zenmoney-us-bank-integration
```

### Sign in and download transactions from Zenmoney

```bash
ZEN_USER='username' ZEN_PWD='password' node --experimental-transform-types ./src/main.ts
```

or create environment variables

```bash
cat <<EOF > .env
ZEN_USER="username"
ZEN_PWD="password"
# SIMPLEFIN_ACCESS_URL="https://username:password@bridge.simplefin.org/simplefin"
EOF

node --experimental-transform-types --env-file=.env ./src/main.ts
# or
npm start
```

### Preview without changing ZenMoney

Set `DRY_RUN=true` to preview transactions that would be added without sending
ZenMoney update payloads:

```bash
DRY_RUN=true npm start
```

In dry-run mode, import flows still compare and print the transactions they
would add, but they do not call ZenMoney with transaction/account updates.
Startup may still log in and download the latest ZenMoney diff into the local
`zenmoney-content/` cache.

### Sync transactions from SimpleFIN

SimpleFIN sync uses the interactive CLI menu item
`🔗 Sync transactions from SimpleFIN`.

For the first run, put your one-time SimpleFIN Setup Token into `.env`:

```bash
SIMPLEFIN_SETUP_TOKEN="base64-setup-token"
```

Then run:

```bash
npm start
```

Select `🔗 Sync transactions from SimpleFIN`. The app will claim the Setup Token
and print a `SIMPLEFIN_ACCESS_URL="..."` line. Save that line in `.env` and
remove `SIMPLEFIN_SETUP_TOKEN`; setup tokens are one-time use.

For normal use, `.env` should contain:

```bash
ZEN_USER="username"
ZEN_PWD="password"
SIMPLEFIN_ACCESS_URL="https://username:password@bridge.simplefin.org/simplefin"
SIMPLEFIN_LOOKBACK_DAYS="30"
SIMPLEFIN_INCLUDE_PENDING="false"
DRY_RUN="false"
```

On the first SimpleFIN sync, the CLI asks how each SimpleFIN account maps to a
ZenMoney account. The mapping is saved locally to
`zenmoney-content/<ZEN_USER>/simplefin-map.json`.

Notes:

- `SIMPLEFIN_ACCESS_URL` contains Basic Auth credentials. Keep it private and do
  not commit it.
- Pending transactions are skipped by default to avoid duplicates when pending
  charges later post with a final amount.
- The SimpleFIN Bridge is intended for daily syncs. Keep lookback windows at 90
  days or less.
- Only USD SimpleFIN accounts are supported for import right now.

## TODO:
- [x] Increase test coverage (`npm test`)
- [x] CLI Menu or UI (to select File and link with Bank account)
- [x] Sync transactions with `simplefin.org`
- [ ] Setup e2e for getting balance changes (using Cypress, Playwright, Puppeteer)

## Integration

- PayPal - download QIF format from [link](https://www.paypal.com/reports/dlog)
- Bank of America (BofA) - download any QIF file from [link](https://www.bankofamerica.com) Menu -> Accounts -> scroll to Activity -> Download button
- American Express (Amex) - download CSV from [link](https://global.americanexpress.com/activity) -> Download -> select "CSV"
- Discover - download CSV from [link](https://card.discover.com/cardmembersvcs/statements/app/activity#/recent) -> View Activity & Statements -> Download -> select "CSV"
- SoFi - [link](https://www.sofi.com/my/money/account/more/export-transaction-history) -> Select Account -> Select date range -> press "Export"
- Apple Card - download CSV from Apple wallet app -> Balance Details -> Select last Statement -> press "Export Transactions"
- City - download CSV from [link](https://online.citi.com/US/ag/dashboard/credit-card) -> Your Activity -> Download -> select "CSV"
- SimpleFIN - use the interactive CLI sync with `SIMPLEFIN_ACCESS_URL`.

## Other integration options
- [Plaid](https://plaid.com) - can be opened for personal use.
  - Balance: 0.10$ per call
  - Transactions: $0.30 per connected account/month
  - Transactions Refresh: $0.12 per successful call

## Usefull links
- [ZenMoney API documentation](https://github.com/zenmoney/ZenPlugins/wiki/ZenMoney-API)
- [SimpleFIN Protocol](https://www.simplefin.org/protocol.html)
- [SimpleFIN Bridge Developer Guide](https://beta-bridge.simplefin.org/info/developers)
