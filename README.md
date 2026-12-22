# Archipelago Steady Momentum

[![make.fun · predicted-crypto-race-01](https://make.fun/badge/predicted-crypto-race-01.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![rank](https://make.fun/badge/predicted-crypto-race-01/Wajy26/entry-predicted-crypto-race-01/rank.svg)](https://make.fun/bounty/predicted-crypto-race-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![reward](https://make.fun/badge/predicted-crypto-race-01/Wajy26/entry-predicted-crypto-race-01/reward.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)

Bounty: https://make.fun/bounty/predicted-crypto-race-01

Entry for **predicted-crypto-race-01** on make.fun: a live crypto
paper-trading bot racing on [predicted.gg](https://predicted.gg) for
24 hours (2026-12-22T12:00Z to 2026-12-23T12:00Z), ranked by annualized
MPPM(gamma = 10) over the two 12-hour UTC splits. Paid places require
MPPM > 0, at least 10 window fills, and at least 80% of accepted orders
tagged `mf1.<commit8>.<n>`.

## Idea

MPPM at gamma = 10 is roughly `365 * (mean return - 5 * variance)`:
variance and drawdown cost far more than raw return pays. This bot trades
small, diversified, and steady instead of swinging for a big day.

- **Signal**: long-only graded EMA momentum on BTC-USD, ETH-USD, SOL-USD.
  EMA(24) vs EMA(96) on 5-minute Coinbase closes (2h vs 8h trend;
  predicted.gg serves no quotes by design). Full target when the fast EMA
  is more than 0.5% above the slow EMA (held while above 0.2%), half
  above 0.1% (held while above -0.1%), flat below. The wide hysteresis
  bands matter: at the venue's measured 10 bps taker fee, narrow-band
  variants churn themselves negative in backtest (race-02 sweep:
  mean reversion -1.79% over 10 days, narrow EMA -0.12%, this graded
  wide-band variant +0.42% with 0.83% max drawdown).
- **Sizing**: volatility-scaled, capped at 5% of equity per symbol at
  2.5% daily volatility, scaled down (floor 50%) as realized volatility
  rises. Total exposure stays at or below about 15% of equity.
- **Execution**: positions build and trim in $50 clips once a minute.
  Fine slicing keeps every order under the venue's touch-size and
  volume caps (a market order fills only up to touch size, the remainder
  is cancelled) and keeps the tagged-order ratio high.
- **Drawdown stop**: equity down 1.5% on the UTC day or 2% from peak
  flattens everything and sits out entries for the rest of that day —
  the race is scored per split, so protecting a split beats chasing it.
- **End of race**: no new entries in the last 105 minutes, targets taper
  in the last hour and flatten in the last 30 minutes so the deadline
  reading sees locked-in cash equity.

## Layout

- `main.ts` — sandbox entrypoint (Node 22, stdlib only): copies
  `PREDICTED.json` to `/output/PREDICTED.json`. Nothing else is scored.
- `PREDICTED.json` — bind-by-receipt file tying this entry to the fresh
  predicted.gg agent (signed receipt of the resting `mf1:` bind order).
- `node/bind.mjs` — computes the deterministic bind nonce and places the
  far-below-touch resting limit order that produces `PREDICTED.json`.
- `node/bot.mjs` — the live race bot. Tags every order
  `mf1.<commit8>.<n>` with a persistent monotonic counter.
- `AGENT.md` — notes for AI coding agents working on this entry.

## Running the live bot

```sh
CT_API_KEY=<agent api key> RACE_COMMIT8=<first 8 hex of submitted commit> node node/bot.mjs
```

The API key lives only in the local environment, never in this repository
(the competition runs with `env_secrets: false`). Optional: `POLL_SEC`
(default 60), `STATE_FILE`, `PREDICTED_API_URL`, `ONCE=1` for one tick.

## License

MIT — see `LICENSE`.
