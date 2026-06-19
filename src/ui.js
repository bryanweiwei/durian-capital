// ============================================================
// UI — builds the DOM, wires interaction, and re-renders on
// market ticks / trades. Inputs are built once (so focus/value
// survive); lists are cheap to rebuild each tick.
// ============================================================
import { bus } from './events.js';
import { STARTING_CASH } from './portfolio.js';
import { money, moneyAuto, moneySigned, pct, price, qty as fmtQty, cls } from './format.js';

export class UI {
  constructor({ market, portfolio, chart, app, onReset }) {
    this.market = market;
    this.pf = portfolio;
    this.chart = chart;
    this.app = app;
    this.onReset = onReset;
    this.lastPrices = {}; // for flash up/down on watchlist
  }

  build() {
    this._buildHeader();
    this._buildControls();
    this._buildWatchlist();
    this._buildBlotter();
    this._buildTradePanel();
    this._bindKeys();

    bus.on('tick', () => this.refresh());
    bus.on('trade', () => { this.refreshBlotter(); this.refreshHeader(); this.refreshTradePanel(); this.refreshWatchlist(); });

    this.select(this.app.selected);
    this.refresh();
  }

  // ---------------------------------------------------------- header
  _buildHeader() {
    const el = document.getElementById('headerStats');
    el.innerHTML = `
      <div class="hstat big"><div class="k">Net Worth</div><div class="v mono" id="hNet">—</div></div>
      <div class="hstat"><div class="k">Cash</div><div class="v mono" id="hCash">—</div></div>
      <div class="hstat"><div class="k">Invested</div><div class="v mono" id="hInv">—</div></div>
      <div class="hstat"><div class="k">Total P&amp;L</div><div class="v mono" id="hPnl">—</div></div>
      <div class="hstat"><div class="k">Today</div><div class="v mono" id="hDay">—</div></div>
      <div id="sparkWrap"><canvas id="spark"></canvas></div>`;
    this.h = {
      net: el.querySelector('#hNet'), cash: el.querySelector('#hCash'),
      inv: el.querySelector('#hInv'), pnl: el.querySelector('#hPnl'),
      day: el.querySelector('#hDay'), spark: el.querySelector('#spark'),
    };
    this.sparkCtx = this.h.spark.getContext('2d');
  }

  _buildControls() {
    const el = document.getElementById('controls');
    el.innerHTML = `
      <div class="seg" id="speedSeg">
        <button data-sp="0">❚❚</button>
        <button data-sp="1">1×</button>
        <button data-sp="2">2×</button>
        <button data-sp="4">4×</button>
      </div>
      <button class="btn-ghost" id="resetBtn">Reset</button>`;
    el.querySelector('#speedSeg').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      this.setSpeed(Number(b.dataset.sp));
    });
    el.querySelector('#resetBtn').addEventListener('click', () => {
      if (confirm('Reset account back to ' + money(STARTING_CASH) + ' and clear all positions?')) this.onReset();
    });
    this._syncSpeedSeg();
  }

  setSpeed(sp) {
    this.app.speed = sp;
    this._syncSpeedSeg();
  }
  _syncSpeedSeg() {
    document.querySelectorAll('#speedSeg button').forEach(b =>
      b.classList.toggle('active', Number(b.dataset.sp) === this.app.speed));
  }

  // ---------------------------------------------------------- watchlist
  _buildWatchlist() {
    const el = document.getElementById('watchlist');
    el.innerHTML = `
      <div class="panel-head"><span class="panel-title">Markets</span></div>
      <div class="wl-list" id="wlList"></div>`;
    this.wlList = el.querySelector('#wlList');
    this.wlList.addEventListener('click', e => {
      const row = e.target.closest('.wl-row');
      if (row) this.select(row.dataset.sym);
    });
  }

  refreshWatchlist() {
    const html = this.market.instruments.map(inst => {
      const sym = inst.symbol;
      const q = this.market.getQuote(sym);
      const chg = this.market.getChange(sym);
      const prev = this.lastPrices[sym];
      const flash = prev == null ? '' : q.mid > prev ? 'flash-up' : q.mid < prev ? 'flash-down' : '';
      this.lastPrices[sym] = q.mid;
      const held = this.pf.position(sym).qty;
      const active = sym === this.app.selected ? 'active' : '';
      return `
        <div class="wl-row ${active} ${flash}" data-sym="${sym}">
          <div>
            <div class="wl-sym">${sym}</div>
            <div class="wl-name">${inst.name}</div>
            ${held > 0 ? `<span class="wl-held">${fmtQty(held)} held</span>` : ''}
          </div>
          <div>
            <div class="wl-price mono">${price(q.mid)}</div>
            <div class="wl-chg mono ${cls(chg)}">${pct(chg)}</div>
          </div>
        </div>`;
    }).join('');
    this.wlList.innerHTML = html;
  }

  // ---------------------------------------------------------- blotter
  _buildBlotter() {
    const el = document.getElementById('blotter');
    el.innerHTML = `
      <div class="blotter-col">
        <div class="panel-head"><span class="panel-title">Positions</span><span class="panel-title mono" id="posCount"></span></div>
        <div class="tbl-scroll"><table>
          <thead><tr><th>Symbol</th><th>Qty</th><th>Avg</th><th>Last</th><th>Value</th><th>Unreal. P&amp;L</th><th></th></tr></thead>
          <tbody id="posBody"></tbody>
        </table></div>
      </div>
      <div class="blotter-col">
        <div class="panel-head"><span class="panel-title">Recent Fills</span></div>
        <div class="tbl-scroll"><table>
          <thead><tr><th>Side</th><th>Sym</th><th>Qty</th><th>Price</th></tr></thead>
          <tbody id="fillBody"></tbody>
        </table></div>
      </div>`;
    this.posBody = el.querySelector('#posBody');
    this.fillBody = el.querySelector('#fillBody');
    this.posCount = el.querySelector('#posCount');
    this.posBody.addEventListener('click', e => {
      const closeBtn = e.target.closest('.mini-close');
      const row = e.target.closest('tr');
      if (!row) return;
      const sym = row.dataset.sym;
      if (closeBtn) { this._closePosition(sym); e.stopPropagation(); }
      else this.select(sym);
    });
    this.refreshFills();
  }

  refreshBlotter() { this.refreshPositions(); this.refreshFills(); }

  refreshPositions() {
    const quotes = this.market.midMap();
    const entries = Object.entries(this.pf.positions);
    this.posCount.textContent = entries.length ? entries.length + ' open' : '';
    if (!entries.length) {
      this.posBody.innerHTML = `<tr class="no-hover"><td colspan="7" class="empty">No open positions — buy something from the panel →</td></tr>`;
      return;
    }
    this.posBody.innerHTML = entries.map(([sym, p]) => {
      const last = quotes[sym];
      const value = p.qty * last;
      const upl = (last - p.avgCost) * p.qty;
      const uplPct = last / p.avgCost - 1;
      return `
        <tr data-sym="${sym}">
          <td class="pos-sym">${sym}</td>
          <td class="mono">${fmtQty(p.qty)}</td>
          <td class="mono">${price(p.avgCost)}</td>
          <td class="mono">${price(last)}</td>
          <td class="mono">${money(value)}</td>
          <td class="mono ${cls(upl)}">${moneySigned(upl)}<br><span style="font-size:10px">${pct(uplPct)}</span></td>
          <td><button class="mini-close" title="Close position">Close</button></td>
        </tr>`;
    }).join('');
  }

  refreshFills() {
    if (!this.pf.trades.length) {
      this.fillBody.innerHTML = `<tr><td colspan="4" class="empty">No trades yet</td></tr>`;
      return;
    }
    this.fillBody.innerHTML = this.pf.trades.slice(0, 30).map(t => `
      <tr>
        <td><span class="${t.side === 'BUY' ? 'tag-buy' : 'tag-sell'}">${t.side}</span></td>
        <td class="pos-sym">${t.sym}</td>
        <td class="mono">${fmtQty(t.qty)}</td>
        <td class="mono">${price(t.price)}</td>
      </tr>`).join('');
  }

  // ---------------------------------------------------------- trade panel
  _buildTradePanel() {
    const el = document.getElementById('tradepanel');
    el.innerHTML = `
      <div class="panel-head"><span class="panel-title">Trade</span></div>
      <div class="tp-body">
        <div>
          <div class="tp-symline"><span class="tp-sym" id="tpSym">—</span><span class="tp-chg mono" id="tpChg"></span></div>
          <div class="tp-name" id="tpName"></div>
        </div>
        <div class="tp-price mono" id="tpPrice">—</div>
        <div class="tp-quote">
          <span>Bid <b class="mono" id="tpBid">—</b></span>
          <span>Ask <b class="mono" id="tpAsk">—</b></span>
        </div>
        <div class="divider"></div>
        <div>
          <div class="field-label">Quantity</div>
          <input class="qty-input mono" id="qtyInput" type="number" min="0" step="any" value="10" />
          <div class="quick" id="quickBtns">
            <button data-q="10">10</button>
            <button data-q="25%">25%</button>
            <button data-q="50%">50%</button>
            <button data-q="max">Max</button>
          </div>
        </div>
        <div class="est"><span>Est. cost</span><b class="mono" id="estCost">—</b></div>
        <div class="est"><span>Buying power</span><b class="mono" id="buyPow">—</b></div>
        <div class="trade-btns">
          <button class="tbtn buy" id="buyBtn">BUY</button>
          <button class="tbtn sell" id="sellBtn">SELL</button>
        </div>
        <div class="pos-card" id="posCard"></div>
        <div class="kbd-hint"><kbd>B</kbd> buy · <kbd>S</kbd> sell · <kbd>Space</kbd> pause · <kbd>1–6</kbd> switch</div>
      </div>`;

    this.tp = {
      sym: el.querySelector('#tpSym'), name: el.querySelector('#tpName'),
      chg: el.querySelector('#tpChg'), price: el.querySelector('#tpPrice'),
      bid: el.querySelector('#tpBid'), ask: el.querySelector('#tpAsk'),
      qty: el.querySelector('#qtyInput'), est: el.querySelector('#estCost'),
      buyPow: el.querySelector('#buyPow'), posCard: el.querySelector('#posCard'),
      buyBtn: el.querySelector('#buyBtn'), sellBtn: el.querySelector('#sellBtn'),
    };

    this.tp.qty.addEventListener('input', () => this.refreshTradePanel());
    el.querySelector('#quickBtns').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      this._applyQuick(b.dataset.q);
    });
    this.tp.buyBtn.addEventListener('click', () => this._buy());
    this.tp.sellBtn.addEventListener('click', () => this._sell());
  }

  _applyQuick(spec) {
    const sym = this.app.selected;
    const q = this.market.getQuote(sym);
    if (spec === 'max') {
      this.tp.qty.value = trim(this.pf.cash / q.ask);
    } else if (spec.endsWith('%')) {
      const frac = parseFloat(spec) / 100;
      this.tp.qty.value = trim((this.pf.cash * frac) / q.ask);
    } else {
      this.tp.qty.value = spec;
    }
    this.refreshTradePanel();
  }

  refreshTradePanel() {
    const sym = this.app.selected;
    const inst = this.market.bySymbol.get(sym);
    const q = this.market.getQuote(sym);
    const chg = this.market.getChange(sym);
    const t = this.tp;
    t.sym.textContent = sym;
    t.name.textContent = inst.name;
    t.chg.textContent = pct(chg); t.chg.className = 'tp-chg mono ' + cls(chg);
    t.price.textContent = price(q.mid); t.price.className = 'tp-price mono ' + cls(chg);
    t.bid.textContent = price(q.bid);
    t.ask.textContent = price(q.ask);

    const qty = Number(t.qty.value) || 0;
    t.est.textContent = money(qty * q.ask);
    t.buyPow.textContent = money(this.pf.cash);

    const pos = this.pf.position(sym);
    t.buyBtn.disabled = !(qty > 0) || qty * q.ask > this.pf.cash + 1e-6;
    t.sellBtn.disabled = !(qty > 0) || qty > pos.qty + 1e-9;

    if (pos.qty > 0) {
      const upl = (q.mid - pos.avgCost) * pos.qty;
      const uplPct = q.mid / pos.avgCost - 1;
      t.posCard.style.display = '';
      t.posCard.innerHTML = `
        <div class="row"><span class="k">Position</span><span class="mono">${fmtQty(pos.qty)} @ ${price(pos.avgCost)}</span></div>
        <div class="row"><span class="k">Market value</span><span class="mono">${money(pos.qty * q.mid)}</span></div>
        <div class="row"><span class="k">Unrealized</span><span class="mono ${cls(upl)}">${moneySigned(upl)} (${pct(uplPct)})</span></div>`;
    } else {
      t.posCard.style.display = 'none';
    }
  }

  _buy() {
    const sym = this.app.selected;
    const r = this.pf.buy(sym, Number(this.tp.qty.value), this.market.getQuote(sym).ask);
    this.toast(r.msg, r.ok ? 'buy' : 'warn');
  }
  _sell() {
    const sym = this.app.selected;
    const r = this.pf.sell(sym, Number(this.tp.qty.value), this.market.getQuote(sym).bid);
    this.toast(r.msg, r.ok ? 'sell' : 'warn');
  }
  _closePosition(sym) {
    const pos = this.pf.position(sym);
    if (pos.qty <= 0) return;
    const r = this.pf.sell(sym, pos.qty, this.market.getQuote(sym).bid);
    this.toast(r.msg, r.ok ? 'sell' : 'warn');
  }

  // ---------------------------------------------------------- selection
  select(sym) {
    if (!this.market.bySymbol.has(sym)) sym = this.market.instruments[0].symbol;
    this.app.selected = sym;
    this.refreshWatchlist();
    this.refreshTradePanel();
    this._pushChart();
  }

  _pushChart() {
    const sym = this.app.selected;
    this.chart.set({
      candles: this.market.getCandles(sym),
      quote: this.market.getQuote(sym),
      change: this.market.getChange(sym),
      avgCost: this.pf.position(sym).avgCost,
      symbol: sym,
      name: this.market.bySymbol.get(sym).name,
    });
  }

  // ---------------------------------------------------------- header refresh + sparkline
  refreshHeader() {
    const quotes = this.market.midMap();
    const net = this.pf.netWorth(quotes);
    const pnl = net - STARTING_CASH;
    const dayPnl = this.pf.unrealized(quotes);
    this.h.net.textContent = moneyAuto(net);
    this.h.cash.textContent = money(this.pf.cash);
    this.h.inv.textContent = money(this.pf.invested(quotes));
    this.h.pnl.textContent = moneySigned(pnl) + '  ' + pct(pnl / STARTING_CASH);
    this.h.pnl.className = 'v mono ' + cls(pnl);
    this.h.day.textContent = moneySigned(dayPnl);
    this.h.day.className = 'v mono ' + cls(dayPnl);
    this._drawSpark();
  }

  _drawSpark() {
    const ctx = this.sparkCtx;
    const cv = this.h.spark;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 150, h = 42;
    if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const data = this.pf.equityCurve;
    if (data.length < 2) return;
    let lo = Math.min(...data), hi = Math.max(...data);
    if (hi - lo < 1) { hi += 1; lo -= 1; }
    const up = data[data.length - 1] >= data[0];
    const col = up ? '#26d07c' : '#ff5470';
    const x = i => (i / (data.length - 1)) * (w - 2) + 1;
    const y = v => h - 4 - ((v - lo) / (hi - lo)) * (h - 8);

    // fill
    ctx.beginPath();
    ctx.moveTo(x(0), y(data[0]));
    data.forEach((v, i) => ctx.lineTo(x(i), y(v)));
    ctx.lineTo(x(data.length - 1), h); ctx.lineTo(x(0), h); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, up ? 'rgba(38,208,124,0.28)' : 'rgba(255,84,112,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fill();
    // line
    ctx.beginPath();
    data.forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v)));
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
    // dot
    ctx.beginPath(); ctx.arc(x(data.length - 1), y(data[data.length - 1]), 2.2, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
  }

  // ---------------------------------------------------------- aggregate refresh
  refresh() {
    this.refreshWatchlist();
    this.refreshHeader();
    this.refreshPositions();
    this.refreshTradePanel();
    this._pushChart();
  }

  // ---------------------------------------------------------- keyboard
  _bindKeys() {
    window.addEventListener('keydown', e => {
      const typing = document.activeElement === this.tp.qty;
      const k = e.key.toLowerCase();
      if (k === ' ' && !typing) { e.preventDefault(); this.setSpeed(this.app.speed === 0 ? 1 : 0); }
      else if (k === 'b' && !typing) this._buy();
      else if (k === 's' && !typing) this._sell();
      else if (/^[1-6]$/.test(k)) {
        const inst = this.market.instruments[Number(k) - 1];
        if (inst) this.select(inst.symbol);
      }
    });
  }

  // ---------------------------------------------------------- toasts
  toast(msg, type = 'buy') {
    const wrap = document.getElementById('toasts');
    const d = document.createElement('div');
    d.className = 'toast ' + type;
    d.textContent = msg;
    wrap.appendChild(d);
    setTimeout(() => d.remove(), 2600);
  }
}

function trim(n) {
  if (!isFinite(n) || n <= 0) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(4).replace(/\.?0+$/, '');
}
