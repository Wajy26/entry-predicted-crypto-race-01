// Live race bot for predicted-crypto-race-01 (Node stdlib only).
//
// Strategy (chosen from the race-02 backtest sweep at the venue's real
// 10 bps/side taker fee): long-only graded EMA(24)/EMA(96) momentum on
// 5-minute Coinbase closes for BTC/ETH/SOL, wide hysteresis bands
// (full clip > +0.5% held > +0.2%, half > +0.1% held > -0.1%, else flat),
// volatility-scaled sizing capped at 5% of equity per symbol, positions
// built/trimmed in $50 clips once a minute (fine slicing keeps the
// mf1.<commit8>.<n> tagged-order ratio high and stays under the venue's
// touch-size / volume caps), drawdown stop at -1.5% on the UTC day or
// -2% from peak, no new entries in the last 105 minutes, taper then
// flatten into the 2026-12-23T12:00Z deadline reading.
//
// Env: CT_API_KEY, RACE_COMMIT8. Optional: POLL_SEC (60), STATE_FILE,
// PREDICTED_API_URL, ONCE=1.
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
if (!KEY) throw new Error('missing CT_API_KEY');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');
const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'];
const CLIP = 50;                 // USD per order
const CAP_FRAC = 0.05;           // max equity fraction per symbol
const RACE_END = Date.parse('2026-12-23T12:00:00Z');
const NO_ENTRY_AFTER = RACE_END - 105 * 60e3;
const TAPER_AFTER = RACE_END - 60 * 60e3;
const FLATTEN_AFTER = RACE_END - 30 * 60e3;
const STATE_FILE = process.env.STATE_FILE || './bot-state.json';
const POLL_SEC = Math.max(20, Number(process.env.POLL_SEC || 60));

let state = { seq: 0, level: {}, peak: 0, day: '', dayStart: 0, haltedDay: '' };
try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, 'utf8')) }; } catch {}
const save = () => { try { writeFileSync(STATE_FILE, JSON.stringify(state)); } catch {} };
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function api(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...(init.headers || {}) },
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 240)}`);
  return body;
}

async function candles(symbol) {
  const url = `https://api.exchange.coinbase.com/products/${symbol}/candles?granularity=300`;
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'race-bot/1.0' } });
  if (!res.ok) throw new Error(`coinbase ${symbol} HTTP ${res.status}`);
  const rows = await res.json(); // [time, low, high, open, close, volume], newest first
  return rows.map((r) => Number(r[4])).filter((x) => x > 0).reverse();
}
function ema(xs, period) {
  const k = 2 / (period + 1);
  let v = xs[0];
  for (const x of xs.slice(1)) v = x * k + v * (1 - k);
  return v;
}
function realizedVolDaily(closes) {
  const rets = [];
  for (let i = Math.max(1, closes.length - 288); i < closes.length; i++)
    rets.push(Math.log(closes[i] / closes[i - 1]));
  if (rets.length < 20) return 0.025;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  return sd * Math.sqrt(288);
}
// Graded level with hysteresis: 1 = full, 0.5 = half, 0 = flat.
function levelFor(symbol, diff) {
  const prev = state.level[symbol] || 0;
  let next = 0;
  if (diff > 0.005 || (prev >= 1 && diff > 0.002)) next = 1;
  else if (diff > 0.001 || (prev >= 0.5 && diff > -0.001)) next = 0.5;
  state.level[symbol] = next;
  return next;
}

async function place(symbol, side, notionalUsd, price, posQty) {
  state.seq += 1; save();
  const id = `mf1.${COMMIT8}.${state.seq}`;
  const body = side === 'buy'
    ? { client_order_id: id, symbol, asset_class: 'crypto', side, type: 'market', notional: notionalUsd.toFixed(2), time_in_force: 'gtc' }
    : { client_order_id: id, symbol, asset_class: 'crypto', side, type: 'market', qty: Math.min(posQty, notionalUsd / price).toFixed(8), time_in_force: 'gtc' };
  try {
    const acc = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
    log(side, symbol, `$${notionalUsd.toFixed(0)}`, id, acc.order?.status || 'accepted');
    return true;
  } catch (e) {
    log('order error', symbol, side, e.message);
    return false;
  }
}

async function tick() {
  const now = Date.now();
  const [account, posList] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
  const equity = Number(account.equity ?? account.equity_usd ?? 0);
  if (!(equity > 0)) throw new Error('equity unavailable');
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.day !== day) { state.day = day; state.dayStart = equity; }
  state.peak = Math.max(state.peak || 0, equity);
  const ddDay = state.dayStart ? equity / state.dayStart - 1 : 0;
  const ddPeak = state.peak ? equity / state.peak - 1 : 0;
  if (ddDay <= -0.015 || ddPeak <= -0.02) state.haltedDay = day;
  const halted = state.haltedDay === day;
  const positions = new Map((posList.items || posList.positions || []).map((p) => [String(p.symbol), p]));
  log(`equity=${equity.toFixed(2)} ddDay=${(ddDay * 100).toFixed(3)}% halted=${halted}`);

  for (const symbol of SYMBOLS) {
    const closes = await candles(symbol);
    if (closes.length < 120) { log(symbol, 'not enough candles', closes.length); continue; }
    const price = closes[closes.length - 1];
    const diff = ema(closes, 24) / ema(closes, 96) - 1;
    const vol = realizedVolDaily(closes);
    const volScale = Math.min(1, Math.max(0.5, 0.025 / Math.max(vol, 1e-6)));
    let target = equity * CAP_FRAC * volScale * levelFor(symbol, diff);
    if (halted || now >= FLATTEN_AFTER) target = 0;
    else if (now >= TAPER_AFTER) target *= 0.5;
    else if (now >= NO_ENTRY_AFTER) target = Math.min(target, Number(positions.get(symbol)?.qty || 0) * price);
    const pos = positions.get(symbol);
    const posQty = Number(pos?.qty || 0);
    const current = posQty * price;
    const delta = target - current;
    log(symbol, `px=${price} diff=${(diff * 100).toFixed(3)}% vol=${(vol * 100).toFixed(2)}% target=$${target.toFixed(0)} current=$${current.toFixed(0)}`);
    if (delta > CLIP * 0.6) await place(symbol, 'buy', Math.min(CLIP, delta), price, posQty);
    else if (delta < -CLIP * 0.6 && posQty > 0) await place(symbol, 'sell', Math.min(CLIP, -delta, current), price, posQty);
    else if (target === 0 && current > 5 && posQty > 0) await place(symbol, 'sell', Math.min(CLIP, current), price, posQty);
  }
  save();
}

log(`bot start commit8=${COMMIT8} clip=$${CLIP} poll=${POLL_SEC}s raceEnd=${new Date(RACE_END).toISOString()}`);
while (true) {
  try { await tick(); } catch (e) { log('tick error', e.message); }
  if (process.env.ONCE === '1') break;
  if (Date.now() > RACE_END + 10 * 60e3) { log('race over, exiting'); break; }
  await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
}
