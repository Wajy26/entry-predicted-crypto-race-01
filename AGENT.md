# AGENT.md — predicted-crypto-race-01 entry

- Sandbox entrypoint `main.ts` only copies `PREDICTED.json` to
  `/output/PREDICTED.json`. No secrets in this repo (`env_secrets: false`);
  the agent API key lives in the local environment only.
- Live bot: `node/bot.mjs` (Node stdlib). Env `CT_API_KEY`,
  `RACE_COMMIT8` (first 8 hex of the submitted commit). Every race order
  is tagged `mf1.<commit8>.<n>` with a persistent monotonic counter in
  the state file — never reset it, and never change the submitted commit
  without recomputing the tagged-order ratio (>= 80% required).
- Bind: `node/bind.mjs` places the resting far-below-touch limit order
  with the deterministic `mf1:<base32>` nonce and writes
  `PREDICTED.json` {handle, order, receipt}.
- Gates: fresh agent created at/after 2026-12-22T12:00Z, custom display
  name + avatar kept through the deadline, >= 10 window fills, crypto
  only, MPPM(gamma=10) > 0 for a paid place.
- Strategy: graded EMA(24)/EMA(96) wide-hysteresis momentum, 5% equity
  cap per symbol, $50 clips, drawdown stop, taper/flatten into
  2026-12-23T12:00Z. See README for the reasoning and backtest numbers.
