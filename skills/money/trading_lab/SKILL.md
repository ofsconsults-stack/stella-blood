---
name: trading_lab
description: Tests and trains trading strategies on real prices, and trades with simulated money in the background.
keywords: [trading lab, paper trade, paper trading, simulated trading, backtest, trading strategy, trading strategies, train a trading model, trading bot, hummingbot, simulated money]
hosts: [api.hyperliquid.xyz]
needs: [store]
platforms: [desktop, mobile]
version: 1.0.0
---

# Trading lab

Reads hourly prices of the last seven months from Hyperliquid, without an account. It tries about fifty variants of four kinds
of strategy, one of them a trained model. Each is chosen on the past and judged only on the period after it, with fees and
worse prices than shown. See `docs/trading-lab.md` for the rules.

There is no way to trade with real money here.
