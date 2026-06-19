// ============================================================
// Durian Capital — bootstrap & main loop.
// Wires market + portfolio + chart + UI, runs the sim clock,
// and persists state to localStorage.
// ============================================================
import { Market } from './market.js';
import { Portfolio } from './portfolio.js';
import { Chart } from './chart.js';
import { UI } from './ui.js';
import { bus } from './events.js';
import { loadState, saveState, clearState } from './store.js';

const saved = loadState();

const market = new Market();
const portfolio = new Portfolio(saved?.portfolio);
const app = {
  selected: market.bySymbol.has(saved?.selected) ? saved.selected : market.instruments[0].symbol,
  speed: 1,
};

const chart = new Chart(document.getElementById('chart'));

const ui = new UI({
  market, portfolio, chart, app,
  onReset: () => {
    clearState();
    location.reload();
  },
});
ui.build();

// ---- persistence ----
function persist() {
  saveState({ portfolio: portfolio.toJSON(), selected: app.selected });
}
bus.on('trade', persist);
bus.on('candle', () => {
  portfolio.recordEquity(market.midMap());
  persist();
});

window.addEventListener('beforeunload', persist);

// ---- main loop: fixed-interval market ticks (speed-scaled) + per-frame chart draw ----
const BASE_TICK_MS = 220; // wall-clock ms per simulation tick at 1×
let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = now - last;
  last = now;

  if (app.speed > 0) {
    acc += dt * app.speed;
    let guard = 0;
    while (acc >= BASE_TICK_MS && guard < 20) { // guard against tab-unfocus catch-up storms
      market.step();
      acc -= BASE_TICK_MS;
      guard++;
    }
    if (guard >= 20) acc = 0;
  }

  chart.draw();
}

requestAnimationFrame(frame);

// expose a little for tinkering in the console
window.DurianCapital = { market, portfolio, app };
