// ============================================================
// Chart — hand-rolled canvas candlestick renderer with volume,
// last-price + average-cost lines, and a hover crosshair tooltip.
// ============================================================
import { price as fmtPrice, pct } from './format.js';

const UP = '#26d07c', DOWN = '#ff5470', GRID = 'rgba(255,255,255,0.045)';
const TXT_DIM = '#8696ad', ACCENT = '#ffce4d';

export class Chart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.data = null; // { candles, quote, change, avgCost, symbol, name }
    this.mouse = { x: -1, y: -1, on: false };
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.addEventListener('mousemove', e => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
      this.mouse.on = true;
    });
    canvas.addEventListener('mouseleave', () => { this.mouse.on = false; });

    this._resize();
    if (window.ResizeObserver) {
      new ResizeObserver(() => this._resize()).observe(canvas);
    } else {
      window.addEventListener('resize', () => this._resize());
    }
  }

  _resize() {
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  set(data) { this.data = data; }

  draw() {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    // backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0e131d'); bg.addColorStop(1, '#0b0f17');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    const d = this.data;
    if (!d || !d.candles || d.candles.length < 2) return;

    const padL = 10, padR = 66, padT = 12, padB = 10;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const volH = plotH * 0.16;
    const priceH = plotH - volH - 8;

    // how many candles fit
    const cw = clamp(plotW / Math.min(d.candles.length, MAX_VIS), 3.2, 16);
    const count = Math.max(2, Math.min(d.candles.length, Math.floor(plotW / cw)));
    const vis = d.candles.slice(-count);

    // price + volume range over the visible window
    let lo = Infinity, hi = -Infinity, maxV = 0;
    for (const c of vis) { if (c.l < lo) lo = c.l; if (c.h > hi) hi = c.h; if (c.v > maxV) maxV = c.v; }
    if (d.avgCost > 0) { lo = Math.min(lo, d.avgCost); hi = Math.max(hi, d.avgCost); }
    const pad = (hi - lo) * 0.08 || hi * 0.01 || 1;
    hi += pad; lo -= pad;
    const span = hi - lo || 1;

    const yP = p => padT + (1 - (p - lo) / span) * priceH;
    const xI = i => padL + i * cw + cw / 2;
    const volBase = padT + priceH + 8 + volH;

    // ---- horizontal grid + price axis ----
    ctx.font = '11px ui-monospace, "SF Mono", Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    const steps = 5;
    for (let k = 0; k <= steps; k++) {
      const p = lo + (span) * k / steps;
      const y = yP(p);
      ctx.strokeStyle = GRID;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.fillStyle = TXT_DIM; ctx.textAlign = 'left';
      ctx.fillText(fmtPrice(p), padL + plotW + 6, y);
    }

    // ---- volume bars ----
    for (let i = 0; i < vis.length; i++) {
      const c = vis[i];
      const bh = maxV ? (c.v / maxV) * volH : 0;
      ctx.fillStyle = c.c >= c.o ? 'rgba(38,208,124,0.22)' : 'rgba(255,84,112,0.22)';
      const bx = xI(i) - cw * 0.35;
      ctx.fillRect(bx, volBase - bh, cw * 0.7, bh);
    }

    // ---- candles ----
    for (let i = 0; i < vis.length; i++) {
      const c = vis[i];
      const up = c.c >= c.o;
      const col = up ? UP : DOWN;
      const x = xI(i);
      // wick
      ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yP(c.h)); ctx.lineTo(x, yP(c.l)); ctx.stroke();
      // body
      const yo = yP(c.o), yc = yP(c.c);
      const top = Math.min(yo, yc);
      const bh = Math.max(1.2, Math.abs(yc - yo));
      ctx.fillStyle = col;
      ctx.fillRect(x - cw * 0.34, top, cw * 0.68, bh);
    }

    // ---- average-cost line ----
    if (d.avgCost > 0) {
      const y = yP(d.avgCost);
      dashed(ctx, padL, y, padL + plotW, y, ACCENT, 0.9);
      tag(ctx, padL + plotW, y, 'AVG ' + fmtPrice(d.avgCost), '#3a2f08', ACCENT, padR);
    }

    // ---- last price line + label ----
    const last = d.quote ? d.quote.mid : vis[vis.length - 1].c;
    const lastUp = (d.change ?? 0) >= 0;
    const ly = yP(last);
    dashed(ctx, padL, ly, padL + plotW, ly, lastUp ? UP : DOWN, 0.55);
    tag(ctx, padL + plotW, ly, fmtPrice(last), '#08110b', lastUp ? UP : DOWN, padR);

    // ---- crosshair + OHLC tooltip ----
    const m = this.mouse;
    if (m.on && m.x >= padL && m.x <= padL + plotW && m.y >= padT && m.y <= padT + plotH) {
      const idx = clampInt(Math.floor((m.x - padL) / cw), 0, vis.length - 1);
      const c = vis[idx];
      const cxp = xI(idx);
      ctx.strokeStyle = 'rgba(230,237,246,0.25)';
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(cxp, padT); ctx.lineTo(cxp, padT + plotH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(padL, m.y); ctx.lineTo(padL + plotW, m.y); ctx.stroke();
      ctx.setLineDash([]);

      // price at cursor
      const pAtY = lo + (1 - (m.y - padT) / priceH) * span;
      tag(ctx, padL + plotW, m.y, fmtPrice(pAtY), '#0b0f17', '#e6edf6', padR);

      // OHLC box (top-left, or top-right if cursor is on the left)
      const chg = (c.c / c.o - 1);
      const lines = [
        ['O', fmtPrice(c.o)], ['H', fmtPrice(c.h)],
        ['L', fmtPrice(c.l)], ['C', fmtPrice(c.c)],
        ['%', pct(chg)],
      ];
      drawOHLC(ctx, m.x < w / 2 ? padL + plotW - 132 : padL + 8, padT + 8, lines, chg >= 0);
    }

    // ---- title overlay ----
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#e6edf6';
    ctx.font = '800 22px -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(d.symbol, padL + 6, padT + 24);
    const symW = ctx.measureText(d.symbol).width;
    ctx.fillStyle = TXT_DIM; ctx.font = '12px -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(d.name, padL + 12 + symW, padT + 24);

    ctx.font = '800 16px ui-monospace, "SF Mono", Consolas, monospace';
    ctx.fillStyle = lastUp ? UP : DOWN;
    const chgTxt = pct(d.change ?? 0);
    ctx.fillText(fmtPrice(last) + '   ' + chgTxt, padL + 6, padT + 46);
  }
}

const MAX_VIS = 160;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const clampInt = (v, a, b) => Math.max(a, Math.min(b, v | 0));

function dashed(ctx, x1, y1, x2, y2, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.restore();
}

// price label tag pinned to the right axis gutter
function tag(ctx, xRight, y, text, fg, bg, padR) {
  ctx.save();
  ctx.font = '11px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const w = Math.max(padR - 6, ctx.measureText(text).width + 12);
  const h = 16;
  const x = xRight + 4;
  ctx.fillStyle = bg;
  roundRect(ctx, x, y - h / 2, w, h, 3); ctx.fill();
  ctx.fillStyle = fg;
  ctx.fillText(text, x + 5, y + 0.5);
  ctx.restore();
}

function drawOHLC(ctx, x, y, lines, up) {
  ctx.save();
  const w = 124, lh = 17, h = lines.length * lh + 10;
  ctx.fillStyle = 'rgba(8,12,20,0.9)';
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, 7); ctx.fill(); ctx.stroke();
  ctx.font = '11px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.textBaseline = 'middle';
  lines.forEach((ln, i) => {
    const yy = y + 12 + i * lh;
    ctx.textAlign = 'left'; ctx.fillStyle = TXT_DIM;
    ctx.fillText(ln[0], x + 10, yy);
    ctx.textAlign = 'right';
    ctx.fillStyle = ln[0] === '%' ? (up ? UP : DOWN) : '#e6edf6';
    ctx.fillText(ln[1], x + w - 10, yy);
  });
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
