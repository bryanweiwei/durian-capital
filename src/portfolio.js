// ============================================================
// Portfolio — cash, positions, realized/unrealized P&L, blotter.
// Long-only (no shorting): you can't sell more than you hold.
// ============================================================
import { bus } from './events.js';

export const STARTING_CASH = 100_000;

export class Portfolio {
  constructor(state) {
    this.cash       = state?.cash       ?? STARTING_CASH;
    this.positions  = state?.positions  ?? {};        // symbol -> { qty, avgCost }
    this.realized   = state?.realized   ?? 0;
    this.trades     = state?.trades     ?? [];        // most-recent-first
    this.equityCurve = state?.equityCurve ?? [STARTING_CASH];
    this.startedAt  = state?.startedAt  ?? Date.now();
  }

  position(sym) {
    return this.positions[sym] || { qty: 0, avgCost: 0 };
  }

  buy(sym, q, price) {
    q = Number(q);
    if (!(q > 0) || !isFinite(q)) return { ok: false, msg: 'Enter a quantity' };
    const cost = q * price;
    if (cost > this.cash + 1e-6) return { ok: false, msg: 'Not enough buying power' };

    const p = this.position(sym);
    const newQty = p.qty + q;
    const newPos = { qty: newQty, avgCost: (p.avgCost * p.qty + cost) / newQty };
    this.positions[sym] = newPos;
    this.cash -= cost;
    this._log('BUY', sym, q, price);
    bus.emit('trade');
    return { ok: true, msg: `Bought ${trimQty(q)} ${sym}` };
  }

  sell(sym, q, price) {
    q = Number(q);
    const p = this.position(sym);
    if (!(q > 0) || !isFinite(q)) return { ok: false, msg: 'Enter a quantity' };
    if (q > p.qty + 1e-9) return { ok: false, msg: `You only hold ${trimQty(p.qty)} ${sym}` };

    const proceeds = q * price;
    this.realized += (price - p.avgCost) * q;
    const remaining = p.qty - q;
    if (remaining <= 1e-9) delete this.positions[sym];
    else this.positions[sym] = { qty: remaining, avgCost: p.avgCost };
    this.cash += proceeds;
    this._log('SELL', sym, q, price);
    bus.emit('trade');
    return { ok: true, msg: `Sold ${trimQty(q)} ${sym}` };
  }

  invested(quotes) {
    let v = 0;
    for (const [sym, p] of Object.entries(this.positions)) v += p.qty * (quotes[sym] ?? p.avgCost);
    return v;
  }
  netWorth(quotes)   { return this.cash + this.invested(quotes); }
  unrealized(quotes) {
    let v = 0;
    for (const [sym, p] of Object.entries(this.positions)) v += (quotes[sym] - p.avgCost) * p.qty;
    return v;
  }
  totalPnl(quotes) { return this.netWorth(quotes) - STARTING_CASH; }

  recordEquity(quotes) {
    this.equityCurve.push(this.netWorth(quotes));
    if (this.equityCurve.length > 180) this.equityCurve.shift();
  }

  _log(side, sym, q, price) {
    this.trades.unshift({ side, sym, qty: q, price, t: Date.now() });
    if (this.trades.length > 60) this.trades.pop();
  }

  toJSON() {
    return {
      cash: this.cash, positions: this.positions, realized: this.realized,
      trades: this.trades, equityCurve: this.equityCurve, startedAt: this.startedAt,
    };
  }
}

function trimQty(q) {
  return Number.isInteger(q) ? q : Number(q.toFixed(4));
}
