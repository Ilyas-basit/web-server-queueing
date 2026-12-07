// ============================================================
// web/app.js — the dashboard
//
// This file connects three things:
//   1. the simulator   (core/simulator.js)  runs the queue, event by event
//   2. the theory      (core/optimize.js -> core/analytic.js) gives the exact formulas
//   3. the page        (index.html)         sliders, numbers, drawings
//
// Everything is plain JavaScript that runs in the browser. The same core/ files
// are used by the automated tests in Node.js.
// ============================================================

import { createSimulation, runSimulation } from '../core/simulator.js';
import * as O from '../core/optimize.js';
import { drawLineChart, drawBarChart, COLORS } from './charts.js';
import { createScene } from './scene.js';
import { renderMarkov } from './markov.js';
import { fmt, ms, pct } from './format.js';

const $ = (id) => document.getElementById(id);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// ------------------------------------------------------------
// State
// ------------------------------------------------------------
const params = { lambda: 8, mu: 5, c: 2, K: 10 };          // K = Infinity means "unlimited queue"
const ui = {
  running: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  speed: 1,                                                  // simulated seconds per real second
  scenario: 'manual',
};

let sim = null;            // the simulator
let resets = 0;            // changes the random seed at each restart
let simTime = 0;           // time shown on screen, in simulated seconds
let scenarioT0 = 0;        // when the current scenario started
let statsSince = 0;        // when the measurements started
let markov = null;         // the Markov diagram
let lastCompare = null;    // last comparison, kept to redraw on resize

// N(t) over time, one sample per screen refresh
const series = { t: [], n: [], lam: [] };

const scene = createScene($('scene'));

// ------------------------------------------------------------
// Load scenarios: lambda as a function of time t (seconds) and of the
// server capacity cap = c * mu (the maximum throughput).
// ------------------------------------------------------------
const SCENARIOS = {
  manual: null,
  normal: (t, cap) => 0.6 * cap,
  pic: (t, cap) => ((t % 60) >= 20 && (t % 60) < 40 ? 1.3 : 0.5) * cap,
  surcharge: (t, cap) => 1.2 * cap,
  montee: (t, cap) => (0.3 + 1.1 * Math.min(t, 60) / 60) * cap,
};
const SCENARIO_TEXT = {
  manual: 'Vous réglez λ avec le curseur.',
  normal: 'λ vaut 60 % de la capacité c·μ, constant.',
  pic: 'λ passe de 50 % à 130 % de la capacité pendant 20 s, puis redescend. Le cycle dure 60 s.',
  surcharge: 'λ vaut 120 % de la capacité : les serveurs ne peuvent plus suivre.',
  montee: 'λ monte de 30 % à 140 % de la capacité en 60 s, puis reste à ce niveau.',
};

// ------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------
const lambdaMax = () => Math.max(20, Math.ceil((1.5 * params.c * params.mu) / 5) * 5);
const windowLength = () => clamp(60 * Math.max(1, ui.speed), 60, 600);   // seconds shown in the N(t) chart
const theoryNow = () => O.theoryFor(params.lambda, params.mu, params.c, params.K);
const kendall = (c, K) => (Number.isFinite(K) ? `M/M/${c}/${K}` : `M/M/${c}`);

// ------------------------------------------------------------
// Building and running the simulation
// ------------------------------------------------------------
function buildSim() {
  resets++;
  sim = createSimulation({ ...params, seed: 1000 + resets });
  simTime = 0;
  scenarioT0 = 0;
  statsSince = 0;
  series.t.length = 0; series.n.length = 0; series.lam.length = 0;
  scene.clear();
  rebuildTheoryViews();
  sample();
}

// Record one point of the N(t) chart, and forget points that left the window.
function sample() {
  series.t.push(simTime);
  series.n.push(sim.getState().inSystem);
  series.lam.push(params.lambda);
  const oldest = simTime - windowLength() * 1.3;
  while (series.t.length > 2 && series.t[1] < oldest) {
    series.t.shift(); series.n.shift(); series.lam.shift();
  }
}

// Let `dt` simulated seconds go by.
function advance(dt) {
  const target = simTime + dt;

  // A load scenario drives lambda
  const profile = SCENARIOS[ui.scenario];
  if (profile) {
    const lam = clamp(Math.round(profile(target - scenarioT0, params.c * params.mu) * 2) / 2, 0.5, lambdaMax());
    if (lam !== params.lambda) {
      params.lambda = lam;
      sim.setRates(params.lambda, params.mu);
      showRates();
      rebuildTheoryViews();
      scheduleCompare(2500);
      updateOptimization();
    }
  }

  // Process every event that happens before `target`
  let processed = 0;
  while (sim.nextEventTime() <= target) {
    const ev = sim.step();
    processed++;
    if (processed <= 40) scene.spawn(ev, sim.getState());     // limit the decoration when events fly by
    if (processed > 30000) break;                              // safety net for extreme settings
  }
  simTime = processed > 30000 ? sim.getState().clock : target;
}

// ------------------------------------------------------------
// Reading the sliders
// ------------------------------------------------------------
function showRates() {
  $('lambda').value = params.lambda;
  $('lambda-out').textContent = `${fmt(params.lambda, params.lambda % 1 ? 1 : 0)} req/s`;
  $('mu-out').textContent = `${fmt(params.mu, params.mu % 1 ? 1 : 0)} req/s`;
}

function showStructure() {
  $('c-out').textContent = params.c;
  $('K-out').textContent = Number.isFinite(params.K) ? params.K : '∞';
}

function syncRanges() {
  $('lambda').max = lambdaMax();
  $('K').min = params.c;
}

function onRates() {
  params.mu = +$('mu').value;
  syncRanges();
  if (ui.scenario === 'manual') params.lambda = clamp(+$('lambda').value, 0.5, lambdaMax());
  sim.setRates(params.lambda, params.mu);
  if (ui.scenario === 'manual') { sim.resetStats(); statsSince = simTime; }   // a new regime: measure again
  showRates();
  rebuildTheoryViews();
  scheduleCompare(250);
  updateAll();
}

function onStructure() {
  params.c = +$('c').value;
  const unlimited = $('K-inf').checked;
  $('K').min = params.c;
  if (+$('K').value < params.c) $('K').value = params.c;
  $('K').disabled = unlimited;
  params.K = unlimited ? Infinity : +$('K').value;
  syncRanges();
  showRates();
  showStructure();
  buildSim();                         // a different system: start again from empty
  scheduleCompare(250);
  updateAll();
}

function onScenario() {
  ui.scenario = document.querySelector('input[name="scenario"]:checked').value;
  $('lambda').disabled = ui.scenario !== 'manual';
  $('scenario-note').textContent = SCENARIO_TEXT[ui.scenario];
  scenarioT0 = simTime;
  sim.resetStats();
  statsSince = simTime;
  updateAll();
}

// ------------------------------------------------------------
// Indicators
// ------------------------------------------------------------
const TILES = [
  { key: 'R', sym: 'R', name: 'Temps de séjour', format: ms, tone: 'green' },
  { key: 'W', sym: 'W', name: 'Attente avant service', format: ms, tone: 'grey' },
  { key: 'Q', sym: 'Q', name: 'Clients dans le système', format: (v) => fmt(v, 2), tone: 'grey' },
  { key: 'Qw', sym: 'Qw', name: 'Clients dans la file', format: (v) => fmt(v, 2), tone: 'grey' },
  { key: 'U', sym: 'U', name: 'Occupation par serveur', format: (v) => pct(v, 1), tone: 'grey' },
  { key: 'X', sym: 'X', name: 'Débit', format: (v) => fmt(v, 2) + ' req/s', tone: 'grey' },
  { key: 'pRejet', sym: 'p(K)', name: 'Probabilité de rejet', format: (v) => pct(v), tone: 'dark' },
];

function buildTiles() {
  $('tiles').innerHTML = TILES.map((t) => `
    <article class="tile tile-${t.tone}" data-key="${t.key}">
      <p class="tile-k"><span>${t.name}</span><b>${t.sym}</b></p>
      <p class="tile-v">—</p>
      <p class="tile-t">théorie —</p>
      <span class="pill idle">mesure en cours</span>
    </article>`).join('');
}

// How far is the measurement from the theory?
function compareToTheory(key, simValue, thValue, served) {
  if (ui.scenario !== 'manual') return { cls: 'idle', text: 'repère théorique' };
  if (thValue === null || thValue === undefined) return { cls: 'idle', text: 'pas de théorie' };
  if (served < 200) return { cls: 'idle', text: 'mesure en cours' };
  const base = Math.abs(thValue);
  const gap = Math.abs(simValue - thValue);
  if (key === 'pRejet' && base < 0.05) {            // small probabilities: compare in percentage points
    return { cls: gap <= 0.005 ? 'ok' : gap <= 0.015 ? 'warn' : 'off', text: `écart ${fmt(gap * 100, 2)} pt` };
  }
  if (base < 1e-9) return { cls: gap < 1e-3 ? 'ok' : 'warn', text: gap < 1e-3 ? 'accord' : `écart ${fmt(gap, 3)}` };
  const rel = gap / base;
  return { cls: rel <= 0.05 ? 'ok' : rel <= 0.15 ? 'warn' : 'off', text: `écart ${fmt(rel * 100, 1)} %` };
}

function updateTiles() {
  const stats = sim.getStats();
  const th = theoryNow();
  const noData = stats.served === 0;
  for (const t of TILES) {
    const el = $('tiles').querySelector(`[data-key="${t.key}"]`);
    const simValue = noData && t.key !== 'pRejet' ? NaN : stats[t.key];
    el.querySelector('.tile-v').textContent = t.format(simValue);
    el.querySelector('.tile-t').textContent = 'théorie ' + (th ? t.format(th[t.key]) : '—');
    const cmp = compareToTheory(t.key, simValue, th ? th[t.key] : null, stats.served);
    const pill = el.querySelector('.pill');
    pill.className = `pill ${cmp.cls}`;
    pill.textContent = cmp.text;
  }
  $('ind-since').textContent = `Mesures depuis t = ${fmt(statsSince, 0)} s · ${stats.served.toLocaleString('fr-FR')} requêtes servies`;

  const rho = params.lambda / (params.c * params.mu);
  const note = $('ind-note');
  note.hidden = !(rho >= 1);
  if (rho >= 1) {
    note.textContent = Number.isFinite(params.K)
      ? 'ρ ≥ 1 : les requêtes arrivent plus vite que les serveurs ne les traitent. La file est bornée, donc le surplus est rejeté.'
      : 'ρ ≥ 1 : le système est instable. La file grandit sans limite et les formules du régime permanent n\'existent pas.';
  }
}

function updateCounters() {
  const stats = sim.getStats();
  const state = sim.getState();
  $('cnt-arr').textContent = stats.arrivals.toLocaleString('fr-FR');
  $('cnt-served').textContent = stats.served.toLocaleString('fr-FR');
  $('cnt-rej').textContent = stats.rejected.toLocaleString('fr-FR');
  $('cnt-queue').textContent = state.queueLength;
  $('cnt-busy').textContent = state.servers.filter(Boolean).length;
  $('sim-clock').textContent = `t = ${fmt(simTime, 1)} s`;
}

function updateModelCard() {
  const th = theoryNow();
  const rho = params.lambda / (params.c * params.mu);
  const limited = Number.isFinite(params.K);
  $('model-name').textContent = kendall(params.c, params.K);
  $('model-rho').textContent = `ρ = ${fmt(rho, 2)}`;
  const status = $('model-status');
  let text;
  if (rho >= 1 && !limited) { status.className = 'pill off'; status.textContent = 'instable'; text = 'La file grandit sans limite.'; }
  else if (rho >= 1) { status.className = 'pill warn'; status.textContent = 'saturé'; text = `La file est pleine : environ ${pct(th.pRejet, 0)} des requêtes sont rejetées.`; }
  else if (rho > 0.85) { status.className = 'pill warn'; status.textContent = 'très chargé'; text = 'Stable, mais le temps de séjour grimpe vite près de ρ = 1.'; }
  else { status.className = 'pill ok'; status.textContent = 'stable'; text = 'Les serveurs absorbent la charge.'; }
  $('model-note').textContent = text;
}

// ------------------------------------------------------------
// Charts
// ------------------------------------------------------------
function drawNChart() {
  const win = windowLength();
  const x1 = Math.max(simTime, win);
  const x0 = x1 - win;
  let maxN = 0;
  for (let i = series.n.length - 1; i >= 0 && series.t[i] >= x0; i--) if (series.n[i] > maxN) maxN = series.n[i];
  const th = theoryNow();
  const top = Math.max(maxN, params.c, Number.isFinite(params.K) ? params.K : 0, th ? th.Q : 0) + 1;

  const hLines = [];
  if (th) hLines.push({ y: th.Q, color: COLORS.white, dash: [7, 5], label: 'Q théorique' });
  if (Number.isFinite(params.K)) hLines.push({ y: params.K, color: COLORS.red, dash: [3, 4], label: 'K' });

  drawLineChart($('chart-n'), {
    height: 280,
    xDomain: [x0, x1],
    yDomain: [0, top],
    xLabel: 'temps simulé (s)',
    yLabel: 'clients',
    yRight: { domain: [0, lambdaMax()], label: 'λ (req/s)' },
    hLines,
    series: [
      { x: series.t, y: series.n, color: COLORS.lime, step: true, fill: true, width: 2.5 },
      { x: series.t, y: series.lam, color: COLORS.amber, step: true, width: 1.8, dash: [2, 3], axis: 'right' },
    ],
  });
}

function drawPnChart() {
  const th = theoryNow();
  const stats = sim.getStats();
  let nMax;
  if (Number.isFinite(params.K)) nMax = Math.min(params.K, 30);
  else if (th) {                                  // stop where the theoretical tail is negligible
    let cumulative = 0;
    nMax = 30;
    for (let n = 0; n <= 30; n++) { cumulative += th.p(n); if (cumulative > 0.995) { nMax = n; break; } }
    nMax = Math.max(nMax, 8);
  } else nMax = clamp(stats.stateFraction.length - 1, 12, 40);

  const labels = [];
  const theory = [];
  const measured = [];
  for (let n = 0; n <= nMax; n++) {
    labels.push(String(n));
    theory.push(th ? th.p(n) : null);
    measured.push(stats.stateFraction[n] || 0);
  }
  drawBarChart($('chart-pn'), {
    height: 260,
    labels,
    xLabel: 'n = clients dans le système',
    yLabel: 'probabilité',
    highlight: sim.getState().inSystem <= nMax ? sim.getState().inSystem : undefined,
    series: [
      { values: theory, color: COLORS.white, outline: true },
      { values: measured, color: COLORS.lime },
    ],
  });
}

// ------------------------------------------------------------
// Comparison M/M/1, M/M/2, M/M/c
// ------------------------------------------------------------
let compareTimer = 0;
function scheduleCompare(delay) {
  clearTimeout(compareTimer);
  compareTimer = setTimeout(updateCompare, delay);
}

function updateCompare() {
  const { lambda, mu, K } = params;
  const cs = [1, 2, params.c > 2 ? params.c : 3];
  $('cmp-load').textContent = `Calcul pour λ = ${fmt(lambda, 1)} req/s et μ = ${fmt(mu, 1)} req/s${Number.isFinite(K) ? `, K = ${K}` : ''}.`;

  const items = cs.map((c, i) => {
    const Kc = Number.isFinite(K) ? Math.max(K, c) : Infinity;
    const th = O.theoryFor(lambda, mu, c, Kc);
    // One quick simulation per configuration (skipped when unstable: it would never settle)
    const measured = th ? runSimulation({ lambda, mu, c, K: Kc, seed: 777 + i, warmup: 3000, departures: 30000 }) : null;
    return { c, K: Kc, th, measured, rho: lambda / (c * mu) };
  });
  const fastest = items.filter((x) => x.th).reduce((a, b) => (!a || b.th.R < a.th.R ? b : a), null);

  $('cmp-cards').innerHTML = items.map((x, i) => {
    let pill;
    if (!x.th) pill = '<span class="pill off">instable</span>';
    else if (x.rho >= 1) pill = '<span class="pill warn">saturé</span>';
    else pill = '<span class="pill ok">stable</span>';
    const row = (label, key, format) => `
      <div><dt>${label}</dt><dd>${x.th ? format(x.th[key]) : '—'}${x.measured ? `<small>simulé ${format(x.measured[key])}</small>` : ''}</dd></div>`;
    const sub = i === 2 && x.c !== 3 ? `${x.c} serveurs (votre réglage)` : `${x.c} serveur${x.c > 1 ? 's' : ''}`;
    return `
      <article class="card card-grey cmp-card">
        <div class="cmp-top"><h3><span class="hl">${kendall(x.c, x.K)}</span></h3>${pill}</div>
        <p class="cmp-sub">${sub}${x === fastest ? ' · <span class="cmp-best">temps de séjour le plus court</span>' : ''}</p>
        <dl class="cmp-grid">
          ${row('Temps de séjour R', 'R', ms)}
          ${row('Attente W', 'W', ms)}
          ${row('Occupation U', 'U', (v) => pct(v, 1))}
          ${row('Rejet', 'pRejet', (v) => pct(v))}
        </dl>
        ${x.th ? '' : '<p class="cmp-sub">ρ ≥ 1 avec une file illimitée : pas de régime permanent.</p>'}
      </article>`;
  }).join('');

  // Response time against the load, for each number of servers
  const lamMax = Math.max(...cs) * mu * 1.15;
  const points = 90;
  const xs = [];
  for (let i = 1; i <= points; i++) xs.push((lamMax * i) / points);
  const styles = [
    { color: COLORS.lime, dash: [] },
    { color: COLORS.white, dash: [9, 5] },
    { color: COLORS.amber, dash: [2, 4] },
  ];
  const lines = items.map((x, i) => ({
    x: xs,
    y: xs.map((l) => {
      const th = O.theoryFor(l, mu, x.c, x.K);
      return th ? th.R * 1000 : null;
    }),
    color: styles[i].color, dash: styles[i].dash, width: 2.5,
    name: kendall(x.c, x.K),
  }));
  $('cmp-legend').innerHTML = lines.map((l) =>
    `<li><i class="sw" style="border-color:${l.color};border-top-style:${l.dash.length ? 'dashed' : 'solid'}"></i>${l.name}</li>`).join('')
    + `<li><i class="sw sw-white" style="border-top-style:dotted"></i>λ actuel</li>`;
  lastCompare = { lines, lamMax, mu, lambda };
  drawCompareChart();
}

function drawCompareChart() {
  if (!lastCompare) return;
  const { lines, lamMax, mu, lambda } = lastCompare;
  drawLineChart($('chart-cmp'), {
    height: 300,
    xDomain: [0, lamMax],
    yDomain: [0, (12 / mu) * 1000],
    xLabel: 'taux d\'arrivée λ (req/s)',
    yLabel: 'temps de séjour R (ms)',
    vLines: [{ x: clamp(lambda, 0, lamMax), color: COLORS.white, dash: [2, 4] }],
    series: lines,
  });
}

// ------------------------------------------------------------
// Optimisation
// ------------------------------------------------------------
let optBest = null;

function readTargets() {
  const targets = {};
  const num = (id) => {
    const raw = $(id).value.trim();
    const v = parseFloat(raw.replace(',', '.'));
    return raw !== '' && Number.isFinite(v) ? v : null;
  };
  const r = num('t-maxR');
  const rej = num('t-maxReject');
  const u = num('t-maxU');
  if (r !== null && r > 0) targets.maxR = r / 1000;
  if (rej !== null && rej >= 0) targets.maxReject = rej / 100;
  if (u !== null && u > 0) targets.maxU = u / 100;
  return targets;
}

function failing(th, targets) {
  if (!th) return ['stabilité'];
  const list = [];
  if (targets.maxR !== undefined && th.R > targets.maxR) list.push('temps de séjour');
  if (targets.maxReject !== undefined && th.pRejet > targets.maxReject) list.push('rejet');
  if (targets.maxU !== undefined && th.U > targets.maxU) list.push('occupation');
  return list;
}

function updateOptimization() {
  const targets = readTargets();
  const { lambda, mu, c, K } = params;
  $('opt-c').textContent = c;

  const hasTargets = Object.keys(targets).length > 0;
  optBest = hasTargets ? O.minServers({ lambda, mu, K, targets }) : null;
  const capacity = hasTargets ? O.minCapacity({ lambda, mu, c, targets }) : null;

  const describe = (th) => `R = ${ms(th.R)} · U = ${pct(th.U, 0)} · rejet = ${pct(th.pRejet)}`;
  if (!hasTargets) {
    $('opt-servers').textContent = '—';
    $('opt-servers-note').textContent = 'Renseignez au moins un objectif.';
    $('opt-capacity').textContent = '—';
    $('opt-capacity-note').textContent = '';
    $('opt-current').textContent = '';
  } else {
    $('opt-servers').textContent = optBest ? `c = ${optBest.c}` : 'aucun';
    $('opt-servers-note').textContent = optBest
      ? describe(optBest.th)
      : (Number.isFinite(K) ? `Aucun nombre de serveurs ne suffit avec K = ${K}. Essayez une capacité plus grande.` : 'Même 64 serveurs ne suffisent pas.');
    $('opt-capacity').textContent = capacity ? `K = ${capacity.K}` : 'impossible';
    $('opt-capacity-note').textContent = capacity
      ? describe(capacity.th)
      : `Avec ${c} serveur${c > 1 ? 's' : ''}, aucune capacité ne respecte tous les objectifs.`;
    const bad = failing(theoryNow(), targets);
    $('opt-current').textContent = bad.length === 0
      ? `Votre configuration (${kendall(c, K)}) respecte les objectifs.`
      : `Votre configuration (${kendall(c, K)}) ne respecte pas : ${bad.join(', ')}.`;
  }
  const apply = $('opt-apply');
  apply.disabled = !optBest || optBest.c === c;
  apply.textContent = optBest ? `Appliquer c = ${optBest.c}` : 'Appliquer';

  // Servers needed according to the load
  const factors = [0.5, 1, 1.5, 2, 3];
  const lambdas = factors.map((f) => +(f * lambda).toFixed(2));
  const rows = hasTargets ? O.serversByLoad({ lambdas, mu, K, targets }) : lambdas.map((l) => ({ lambda: l, c: null, th: null }));
  $('opt-table').querySelector('tbody').innerHTML = rows.map((r, i) => `
    <tr class="${factors[i] === 1 ? 'current' : ''}">
      <td>${fmt(r.lambda, 1)} req/s <small>(×${fmt(factors[i], 1)})</small></td>
      ${r.c ? `<td>${r.c}</td><td>${ms(r.th.R)}</td><td>${pct(r.th.U, 0)}</td><td>${pct(r.th.pRejet)}</td>` : '<td class="none">aucun</td><td>—</td><td>—</td><td>—</td>'}
    </tr>`).join('');

  drawBarChart($('chart-opt'), {
    height: 240,
    labels: rows.map((r) => fmt(r.lambda, 1)),
    xLabel: 'taux d\'arrivée λ (req/s)',
    yLabel: 'serveurs',
    integerTicks: true,
    series: [{ values: rows.map((r) => r.c || 0), color: COLORS.lime }],
  });
}

// ------------------------------------------------------------
// Putting it together
// ------------------------------------------------------------
function rebuildTheoryViews() {
  markov = renderMarkov($('markov-diagram'), params, theoryNow());
}

function updateAll() {
  updateModelCard();
  updateTiles();
  updateCounters();
  const stats = sim.getStats();
  markov.update(stats.stateFraction, sim.getState().inSystem);
  drawNChart();
  drawPnChart();
}

// Run a little before showing anything, so the first screen is a working system
// (a queue already in progress and measurements already under way).
function fastForward(seconds) {
  for (let t = 0; t < seconds; t += 0.1) {
    advance(0.1);
    sample();
    if (t < 20 && t + 0.1 >= 20) { sim.resetStats(); statsSince = simTime; }   // skip the empty start
  }
  scene.clear();
}

let lastFrame = performance.now();
let sinceTiles = 0;
let sinceChart = 0;
let sincePn = 0;

function frame(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;

  if (ui.running) {
    advance(dt * ui.speed);
    sample();
  }
  scene.draw(sim.getState(), params);

  sinceTiles += dt; sinceChart += dt; sincePn += dt;
  if (sinceTiles > 0.2) {
    sinceTiles = 0;
    updateModelCard();
    updateTiles();
    updateCounters();
    markov.update(sim.getStats().stateFraction, sim.getState().inSystem);
  }
  if (sinceChart > 0.1) { sinceChart = 0; drawNChart(); }
  if (sincePn > 0.5) { sincePn = 0; drawPnChart(); }

  requestAnimationFrame(frame);
}

function setRunning(running) {
  ui.running = running;
  $('play').textContent = running ? 'Pause' : 'Lecture';
}

function wire() {
  for (const id of ['lambda', 'mu']) $(id).addEventListener('input', onRates);
  for (const id of ['c', 'K']) $(id).addEventListener('input', onStructure);
  $('K-inf').addEventListener('change', onStructure);
  document.querySelectorAll('input[name="scenario"]').forEach((el) => el.addEventListener('change', onScenario));

  $('play').addEventListener('click', () => setRunning(!ui.running));
  $('step').addEventListener('click', () => {
    setRunning(false);
    const ev = sim.step();
    scene.spawn(ev, sim.getState());
    simTime = sim.getState().clock;
    sample();
    updateAll();
  });
  $('reset').addEventListener('click', () => { buildSim(); updateAll(); });
  $('speed').addEventListener('change', () => { ui.speed = +$('speed').value; });
  $('reset-stats').addEventListener('click', () => { sim.resetStats(); statsSince = simTime; updateAll(); });

  for (const id of ['t-maxR', 't-maxReject', 't-maxU']) $(id).addEventListener('input', updateOptimization);
  $('opt-apply').addEventListener('click', () => {
    if (!optBest) return;
    $('c').value = optBest.c;
    onStructure();
  });

  window.addEventListener('resize', () => { drawNChart(); drawPnChart(); drawCompareChart(); updateOptimization(); });
}

function start() {
  buildTiles();
  syncRanges();
  $('lambda').value = params.lambda;
  $('mu').value = params.mu;
  $('c').value = params.c;
  $('K').value = params.K;
  $('scenario-note').textContent = SCENARIO_TEXT.manual;
  showRates();
  showStructure();
  setRunning(ui.running);
  buildSim();
  fastForward(60);
  wire();
  updateAll();
  updateCompare();
  updateOptimization();
  requestAnimationFrame(frame);
}

start();
