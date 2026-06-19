// ============================================================
// Market engine — simulates instrument prices via geometric
// Brownian motion and aggregates ticks into OHLCV candles.
// ============================================================
import { bus } from './events.js';

const INSTRUMENTS = [
  { symbol: 'DRN',  name: 'Durian Holdings',     price: 42.50,  drift:  0.00004, vol: 0.0048 },
  { symbol: 'GRB',  name: 'GreenRide Mobility',  price: 13.82,  drift:  0.00006, vol: 0.0082 },
  { symbol: 'SEMI', name: 'Selat Semiconductor', price: 188.20, drift:  0.00009, vol: 0.0060 },
  { symbol: 'PALM', name: 'Palm Oil Futures',    price: 3920.0, drift:  0.00002, vol: 0.0042 },
  { symbol: 'BTC',  name: 'Bitcoin',             price: 64200,  drift:  0.00011, vol: 0.0135 },
  { symbol: 'KLSE', name: 'Composite Index',     price: 1564.0, drift:  0.00003, vol: 0.0026 },
];

const TICKS_PER_CANDLE = 8;
const MAX_CANDLES = 220;
const BACKFILL = 90;
const SPREAD_BPS = 6; // half-spread, basis points

// Box–Muller standard normal.
function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export class Market {
  constructor() {
    this.instruments = INSTRUMENTS.map(cfg => this._mkInstrument(cfg));
    this.bySymbol = new Map(this.instruments.map(i => [i.symbol, i]));
    this.instruments.forEach(i => this._backfill(i, BACKFILL));
  }

  _mkInstrument(cfg) {
    return {
      ...cfg,
      closed: [],                      // completed candles
      cur: this._newCandle(cfg.price), // forming candle
      ticks: 0,
      sessionOpen: cfg.price,          // reference for "today's" % change
    };
  }

  _newCandle(open) {
    return { o: open, h: open, l: open, c: open, v: 0 };
  }

  // Advance one price step for an instrument; returns whether a candle closed.
  _step(inst) {
    const move = inst.drift + inst.vol * gauss();
    inst.price = Math.max(0.01, inst.price * Math.exp(move));
    const c = inst.cur;
    c.c = inst.price;
    if (inst.price > c.h) c.h = inst.price;
    if (inst.price < c.l) c.l = inst.price;
    c.v += Math.abs(move) * inst.price * (40 + Math.random() * 60);

    inst.ticks++;
    if (inst.ticks >= TICKS_PER_CANDLE) {
      inst.closed.push(c);
      if (inst.closed.length > MAX_CANDLES) inst.closed.shift();
      inst.cur = this._newCandle(inst.price);
      inst.ticks = 0;
      return true;
    }
    return false;
  }

  // Pre-populate believable history so the chart isn't empty on load.
  _backfill(inst, n) {
    for (let k = 0; k < n * TICKS_PER_CANDLE; k++) this._step(inst);
    // anchor the session-open at the start of visible history
    const visStart = inst.closed[Math.max(0, inst.closed.length - 60)];
    inst.sessionOpen = visStart ? visStart.o : inst.price;
  }

  // One simulation tick across all instruments.
  step() {
    let anyClosed = false;
    for (const inst of this.instruments) {
      if (this._step(inst)) anyClosed = true;
    }
    bus.emit('tick');
    if (anyClosed) bus.emit('candle');
  }

  getCandles(symbol) {
    const inst = this.bySymbol.get(symbol);
    return inst ? inst.closed.concat(inst.cur) : [];
  }

  getQuote(symbol) {
    const inst = this.bySymbol.get(symbol);
    if (!inst) return null;
    const mid = inst.price;
    const half = mid * (SPREAD_BPS / 10000);
    return { mid, bid: mid - half, ask: mid + half };
  }

  getChange(symbol) {
    const inst = this.bySymbol.get(symbol);
    if (!inst) return 0;
    return inst.price / inst.sessionOpen - 1;
  }

  // { symbol: midPrice } map — used for portfolio valuation.
  midMap() {
    const m = {};
    for (const inst of this.instruments) m[inst.symbol] = inst.price;
    return m;
  }
}
