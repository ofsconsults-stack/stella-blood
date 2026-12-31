# Trading lab

A background job that looks for trading signals, tests strategies on live market data with simulated
money, and trains models. It replaces the `hummingbot_*` skills. Planned for phase 5, because it needs
the scheduler, approvals and secure key storage first.

## Why the old skills are not ported as they are

- `hummingbot_paper_trade` sets `paper_trade: True` and then applies `config_overrides`, so a caller can
  switch it to `False`. A paper trade could then become a real one.
- `hummingbot_live_trade` accepts the environment variable `WALLET_CONNECTED=1` as proof of a wallet, and
  has no limits on size or loss and no approval.
- `hummingbot_installer` reports success when the install failed, and installs to a fixed `E:\` path.

## The loop

1. **Collect.** Prices, order books and funding from public feeds. Signal sources (news, on-chain
   flows, whale trackers) are recorded with the time Stella first saw them, so tests can't look ahead.
2. **Propose.** Agents write strategies as data: signals, entry, exit and size. Never as code that runs.
3. **Backtest.** Walk-forward, on periods the strategy was not tuned on, with fees, spread, slippage
   and delays. The number of variants tried counts against the result.
4. **Paper trade.** Live data, simulated money, the same order code as live trading.
5. **Rank.** Compared with holding the asset and with doing nothing. Weak strategies are retired.
6. **Train.** Models retrain on recorded data. A new version starts again at step 3.
7. **Propose for live.** Stella shows the evidence and asks.

## Rules in code, not in prompts

- Paper and live are different types. A paper account has no field for a key, so no setting can turn it live.
- You approve each strategy for live trading, with its account, budget, largest order and daily loss limit.
  The approval covers that version only. A retrained model needs a new one.
- The learning job can't read keys, change limits or place live orders.
- A limit that is hit stops the strategy and tells you. One button stops everything.
- Keys stay in the system key store and must not allow withdrawals.
- Every order, real or simulated, is logged with the signal that caused it.

A strategy that did well in simulation can still lose real money. The app says so at each approval.

## Where it runs

- **Desktop:** at low priority. Training pauses on battery or when a local model needs the memory.
- **Mobile:** shows results, approvals and the stop button. Phones don't allow jobs that run all day, so
  the work happens on a linked desktop. Without one, the phone runs short tests while it charges.

## Stages

Each stage adds a kind of market to the same lab. A stage is done when its strategies have run on paper for four weeks
without errors in the records. Live trading opens per stage, not for everything at once.

| Stage | Markets | Prices | Accounts and wallets |
|---|---|---|---|
| 1 | Coins on centralized exchanges | [ccxt](https://github.com/ccxt/ccxt), over 100 exchanges | API keys without withdrawal rights |
| 2 | Tokens on decentralized exchanges and chains | Hyperliquid first, then quotes from on-chain exchanges for Solana and Ethereum-type chains | WalletConnect and the wallet apps on the device. The wallet signs, Stella never sees the key |
| 3 | Forex | Brokers with an official API, then MetaTrader | The broker's practice account first |
| 4 | Shares | Brokers with an official API | The broker's paper account first. Trading hours, splits and dividends |

"All exchanges, wallets and brokers" means that any of them can be added without changing the lab. Each needs an adapter,
and only venues with an official way in can get one.

## What exists

| Part | Where | State |
|---|---|---|
| Paper account: fees, slippage, order book depth, daily loss limit | `core/paper.blood` | Tested |
| One description for every market | `contracts/market.ts` | Done |
| Price feeds: Gate, Hyperliquid, any ccxt exchange | `trading/feeds/` | Tested with real prices |
| Refusing broken and old prices | `trading/check-book.ts` | Tested |
| Strategies as data, walk-forward tests, a trained model | `trading/strategies.ts`, `trading/backtest.ts` | Tested, also that no strategy can see the future |
| Simulated account at live prices, checked every hour, learns again every day | `trading/paper.ts`, the skill `trading_lab` | Tested with real prices. Runs while Stella is open |
| Signals from news and on-chain flows, exchanges besides Hyperliquid in the lab, live orders | | Not started |

The paper account only buys and sells what it holds. Short selling and borrowed money come with stage 3.

Kraken, Binance, OKX, Bybit, KuCoin, Bitget and Coinbase did not answer from the network this was developed on.
Gate and Hyperliquid did. The app has to show which venues you can reach and may use where you live.
