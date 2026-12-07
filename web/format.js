// ============================================================
// web/format.js — number formatting for the interface (French style: 1 234,5)
// ============================================================

// A number with `digits` decimals. Shows "—" for anything that is not a finite number.
export function fmt(x, digits = 2) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return '—';
  return x.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Seconds -> milliseconds with a sensible number of decimals.
export function ms(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—';
  const v = seconds * 1000;
  const digits = v < 10 ? 2 : v < 100 ? 1 : 0;
  return fmt(v, digits) + ' ms';
}

// A fraction (0.25) -> "25,0 %"
export function pct(x, digits) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return '—';
  const d = digits !== undefined ? digits : (x > 0 && x < 0.1 ? 2 : 1);
  return fmt(x * 100, d) + ' %';
}
