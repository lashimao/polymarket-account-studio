# Polymarket Account Studio

**A read-only multi-account reconciliation dashboard.** Track public positions, redeemable inventory, rolling activity and incomplete data across groups. Compare daily snapshots offline. Node.js 22+, no dependencies.

**多账户工作室公开版。** 从原批量账户管理模块拆出有界并发、各数据源独立核对和汇总逻辑，升级到 Data API v2。可按分组、别名和异常状态筛选，导出当前视图。没有登录、签名、批量下单、资金归集或领奖功能。

## Offline demo

```sh
npm test
node src/cli.mjs demo
node src/cli.mjs file examples/demo.json
```

Open **[src/board.html](src/board.html)** from a local checkout in a browser. No build, server or external assets. Filter by REVIEW to find Cedar. Its open-position feed is incomplete. The dashboard shows a dash and reports coverage of 3/4 accounts with 72.90 in known open value. It still includes all four activity feeds. [Fixture](examples/demo.json) · [Expected snapshot](examples/report.json)

| Alias | Group | Open value | Activity volume | Status |
| --- | --- | ---: | ---: | --- |
| Juniper | North | 60.60 | 19.50 | Redeemable |
| Cedar | North | Unknown | 0 | Review |
| Maple | South | 12.30 | 16.00 | Active |
| Oak | South | 0 | 0 | Quiet |

## Use a private watchlist

Keep the following JSON outside the repository. Replace the placeholder with a **public** wallet address. Use non-identifying aliases. The CLI accepts 1–100 unique addresses and a window of 1–365 days. The public endpoint receives the queried addresses. Never provide credentials.

```json
{"days":30,"accounts":[{"alias":"Desk01","group":"Blue","address":"PUBLIC_ADDRESS_HERE"}]}
```

```sh
node src/cli.mjs scan ../watchlist.json > ../today.json
node src/cli.mjs diff ../yesterday.json ../today.json
```

Open the output snapshot with **Open snapshot**. Export only the selected rows as CSV. Raw addresses and transaction hashes are omitted. Aliases, timestamps, activity counts and amounts can still identify accounts. Keep exports private.

## Failure model

- Four concurrent account workers, with three independent reads per account. A source failure does not discard unrelated measurements. Results keep input order. A nonzero CLI exit means the request itself failed. Always inspect issues on successful runs.
- The [Data API v2](https://docs.polymarket.com/migrate/data-api-v1-to-v2) adapter validates wallet ownership on returned rows, follows opaque cursors and detects duplicate position tokens. Redeemable rows in the OPEN response are excluded before aggregation. Separately fetched feeds can change between requests.
- Each feed is capped at 10 pages of 100 rows. A truncated, failed or malformed feed is marked for review. Unknown amounts stay null. Known sums must be read with the coverage count. Displayed values are position marks, not available cash.
- Activity covers trades in the rolling window. Active days count UTC calendar dates. Group totals for active days count account-days. An empty history means zero trades only when the source is complete.
- Diff joins by stable alias across equal windows and sources. Do not reuse aliases for different accounts. Only accounts in the newer snapshot are listed. Changes in rolling metrics reflect both new and expired observations.
- The [isolation test](test/studio.test.mjs) injects ten failed position reads across 100 synthetic accounts and verifies independent coverage for 300 simulated reads. No real account is part of the fixture.

[Single-wallet and market research](https://github.com/lashimao/polymarket-research-lab) · Independent project · MIT.
