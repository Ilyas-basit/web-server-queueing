// ============================================================
// web/charts.js — two small chart functions drawn by hand on a <canvas>
//
// No chart library: Ilyas can read every line, and the dashboard works offline.
// All charts sit on the dark cards of the interface (dark in both themes), so
// their colours are fixed here.
//
//   drawLineChart : lines and step lines (N(t), response time vs load)
//   drawBarChart  : grouped bars (p(n) theory vs simulation, servers needed)
// ============================================================

export const COLORS = { lime: '#B9FF66', white: '#FFFFFF', amber: '#FFC857', red: '#FF8A8F' };

const TEXT = '#B7B9C6';
const GRID = 'rgba(255,255,255,0.13)';
const AXIS = 'rgba(255,255,255,0.45)';
const FONT = '12px "Space Grotesk", system-ui, sans-serif';

// Size the canvas for the screen's pixel density (sharp text on phones and laptops),
// clear it, and return a drawing context in "CSS pixel" units.
function prepare(canvas, cssHeight) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 320;
  canvas.style.height = cssHeight + 'px';
  const pw = Math.round(w * dpr);
  const ph = Math.round(cssHeight * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, cssHeight);
  return { ctx, w, h: cssHeight };
}

// "Nice" axis values: 0, 5, 10, 15... instead of 0, 4.7, 9.4...
export function niceTicks(min, max, count = 5) {
  if (!(max > min)) max = min + 1;
  const raw = (max - min) / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / magnitude;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * magnitude;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) {
    ticks.push(+v.toFixed(10));
  }
  return ticks;
}

const label = (v) => String(+v.toPrecision(6)).replace('.', ',');

// ------------------------------------------------------------
// Line chart
//
// o = {
//   height, xDomain:[min,max], yDomain:[min,max], xLabel, yLabel,
//   series:  [{ x:[], y:[], color, width, dash:[], step:true|false, fill:true|false, axis:'left'|'right' }],
//   hLines:  [{ y, color, dash, label }],        // horizontal reference lines
//   vLines:  [{ x, color, dash, label }],        // vertical reference lines
//   yRight:  { domain:[min,max], label }         // optional second axis
// }
// A null / NaN value in a series breaks the line (used for "unstable").
// ------------------------------------------------------------
export function drawLineChart(canvas, o) {
  const { ctx, w, h } = prepare(canvas, o.height || 260);
  const m = { l: 54, r: o.yRight ? 54 : 16, t: 14, b: o.xLabel ? 46 : 30 };
  const pw = w - m.l - m.r;
  const ph = h - m.t - m.b;
  const [x0, x1] = o.xDomain;
  const [y0, y1] = o.yDomain;
  const X = (x) => m.l + ((x - x0) / (x1 - x0)) * pw;
  const Y = (y) => m.t + ph - ((y - y0) / (y1 - y0)) * ph;
  const YR = o.yRight
    ? (y) => m.t + ph - ((y - o.yRight.domain[0]) / (o.yRight.domain[1] - o.yRight.domain[0])) * ph
    : Y;

  ctx.font = FONT;
  ctx.lineJoin = 'round';

  // Grid and axis labels
  ctx.fillStyle = TEXT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const v of niceTicks(y0, y1, 5)) {
    const y = Y(v);
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke();
    ctx.fillText(label(v), m.l - 8, y);
  }
  if (o.yRight) {
    ctx.textAlign = 'left';
    for (const v of niceTicks(o.yRight.domain[0], o.yRight.domain[1], 5)) {
      ctx.fillText(label(v), m.l + pw + 8, YR(v));
    }
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const v of niceTicks(x0, x1, Math.max(3, Math.floor(pw / 90)))) {
    const x = X(v);
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.fillText(label(v), x, m.t + ph + 8);
  }
  ctx.strokeStyle = AXIS;
  ctx.beginPath(); ctx.moveTo(m.l, m.t); ctx.lineTo(m.l, m.t + ph); ctx.lineTo(m.l + pw, m.t + ph); ctx.stroke();

  // Axis titles
  ctx.fillStyle = TEXT;
  if (o.xLabel) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(o.xLabel, m.l + pw / 2, h - 2); }
  if (o.yLabel) {
    ctx.save(); ctx.translate(12, m.t + ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.yLabel, 0, 0); ctx.restore();
  }
  if (o.yRight && o.yRight.label) {
    ctx.save(); ctx.translate(w - 10, m.t + ph / 2); ctx.rotate(Math.PI / 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.yRight.label, 0, 0); ctx.restore();
  }

  // Everything below is clipped to the plot area
  ctx.save();
  ctx.beginPath(); ctx.rect(m.l, m.t, pw, ph); ctx.clip();

  for (const line of o.hLines || []) {
    ctx.strokeStyle = line.color; ctx.lineWidth = 1.5; ctx.setLineDash(line.dash || [6, 4]);
    ctx.beginPath(); ctx.moveTo(m.l, Y(line.y)); ctx.lineTo(m.l + pw, Y(line.y)); ctx.stroke();
    if (line.label) {
      ctx.setLineDash([]); ctx.fillStyle = line.color; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText(line.label, m.l + pw - 6, Y(line.y) - 3);
    }
  }
  for (const line of o.vLines || []) {
    ctx.strokeStyle = line.color; ctx.lineWidth = 1.5; ctx.setLineDash(line.dash || [6, 4]);
    ctx.beginPath(); ctx.moveTo(X(line.x), m.t); ctx.lineTo(X(line.x), m.t + ph); ctx.stroke();
    if (line.label) {
      ctx.setLineDash([]); ctx.fillStyle = line.color; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(line.label, X(line.x) + 6, m.t + 4);
    }
  }
  ctx.setLineDash([]);

  for (const s of o.series) {
    const toY = s.axis === 'right' ? YR : Y;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width || 2.5;
    ctx.setLineDash(s.dash || []);
    ctx.beginPath();
    let penDown = false;
    let lastX = 0;
    let lastY = 0;
    let firstX = null;
    for (let i = 0; i < s.x.length; i++) {
      const yv = s.y[i];
      if (yv === null || yv === undefined || !Number.isFinite(yv)) { penDown = false; continue; }
      const px = X(s.x[i]);
      const py = toY(yv);
      if (!penDown) { ctx.moveTo(px, py); penDown = true; if (firstX === null) firstX = px; }
      else if (s.step) { ctx.lineTo(px, lastY); ctx.lineTo(px, py); }
      else { ctx.lineTo(px, py); }
      lastX = px; lastY = py;
    }
    ctx.stroke();
    if (s.fill && firstX !== null) {            // soft area under a step line
      ctx.lineTo(lastX, Y(y0)); ctx.lineTo(firstX, Y(y0)); ctx.closePath();
      ctx.fillStyle = 'rgba(185,255,102,0.14)';
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.setLineDash([]);
}

// ------------------------------------------------------------
// Grouped bar chart
//
// o = { height, labels:[], series:[{ values:[], color, outline:true|false }],
//       yDomain:[0,max] (optional), xLabel, yLabel, integerTicks, highlight: index }
// ------------------------------------------------------------
export function drawBarChart(canvas, o) {
  const { ctx, w, h } = prepare(canvas, o.height || 240);
  const m = { l: 54, r: 16, t: 14, b: o.xLabel ? 46 : 30 };
  const pw = w - m.l - m.r;
  const ph = h - m.t - m.b;

  let yMax = o.yDomain ? o.yDomain[1] : 0;
  if (!o.yDomain) for (const s of o.series) for (const v of s.values) if (v > yMax) yMax = v;
  if (!(yMax > 0)) yMax = 1;
  const ticks = niceTicks(0, yMax * 1.08, o.integerTicks ? Math.min(6, Math.ceil(yMax)) : 5)
    .filter((v) => !o.integerTicks || Number.isInteger(v));
  const top = Math.max(yMax * 1.08, ticks[ticks.length - 1] || 0);
  const Y = (v) => m.t + ph - (v / top) * ph;

  ctx.font = FONT;
  ctx.fillStyle = TEXT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const v of ticks) {
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(m.l, Y(v)); ctx.lineTo(m.l + pw, Y(v)); ctx.stroke();
    ctx.fillText(label(v), m.l - 8, Y(v));
  }
  ctx.strokeStyle = AXIS;
  ctx.beginPath(); ctx.moveTo(m.l, m.t); ctx.lineTo(m.l, m.t + ph); ctx.lineTo(m.l + pw, m.t + ph); ctx.stroke();

  const n = o.labels.length;
  const group = pw / Math.max(1, n);
  const barW = Math.max(2, (group * 0.72) / o.series.length);
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 34))));

  if (o.highlight !== undefined && o.highlight >= 0 && o.highlight < n) {   // current state, as a faint column
    ctx.fillStyle = 'rgba(185,255,102,0.12)';
    ctx.fillRect(m.l + o.highlight * group, m.t, group, ph);
  }

  for (let i = 0; i < n; i++) {
    const gx = m.l + i * group + (group - barW * o.series.length) / 2;
    o.series.forEach((s, k) => {
      const v = s.values[i];
      if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return;
      const x = gx + k * barW;
      const y = Y(v);
      if (s.outline) {
        ctx.strokeStyle = s.color; ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, barW - 2, m.t + ph - y - 1);
      } else {
        ctx.fillStyle = s.color;
        ctx.fillRect(x, y, barW - 1, m.t + ph - y);
      }
    });
    if (i % every === 0) {
      ctx.fillStyle = TEXT; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(o.labels[i], m.l + i * group + group / 2, m.t + ph + 8);
    }
  }

  ctx.fillStyle = TEXT;
  if (o.xLabel) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(o.xLabel, m.l + pw / 2, h - 2); }
  if (o.yLabel) {
    ctx.save(); ctx.translate(12, m.t + ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.yLabel, 0, 0); ctx.restore();
  }
}
