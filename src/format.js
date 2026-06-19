// Number / currency formatting helpers.

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD',
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

const usd0 = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0,
});

export const money = n => usd.format(n ?? 0);

// Compact money for big headline figures keeps cents under ~1M, drops them above.
export const moneyAuto = n => (Math.abs(n) >= 1_000_000 ? usd0.format(n) : usd.format(n));

export const moneySigned = n => (n < 0 ? '−' : '+') + usd.format(Math.abs(n));

export const pct = n => (n >= 0 ? '+' : '−') + Math.abs(n * 100).toFixed(2) + '%';

// Price formatting adapts decimals to magnitude.
export function price(n) {
  if (n == null || !isFinite(n)) return '—';
  const dp = n >= 1000 ? 2 : n >= 1 ? 2 : 4;
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

// Quantity: integers stay clean, fractionals show up to 4 dp.
export function qty(n) {
  if (Number.isInteger(n)) return n.toLocaleString('en-US');
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

export const cls = n => (n > 0 ? 'up' : n < 0 ? 'down' : '');
