// ============================================================
// tests/validate.js — automated validation
//
// Run with:   npm test      (or:  node tests/validate.js)
//
// Part A checks that the formulas are consistent with each other
//         (special cases, Little's law, probabilities add up to 1).
// Part B checks that the SIMULATION matches the THEORY, within a
//         confidence interval, for 7 different configurations.
// ============================================================

import * as A from '../core/analytic.js';
import { replicate, createSimulation } from '../core/simulator.js';
import * as O from '../core/optimize.js';
import { mean, stdDev, halfWidth } from '../core/stats.js';

let failures = 0;

function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

// Are two numbers equal, up to rounding errors?
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));


// ------------------------------------------------------------
// PART A — the formulas agree with each other
// ------------------------------------------------------------
console.log('PART A — consistency of the analytic formulas\n');

// Worked example of the notes: mu = 100, lambda = 50 -> R = 20 ms
check('M/M/1: lambda=50, mu=100 gives R = 20 ms', close(A.mm1(50, 100).R, 0.02));
check('M/M/1: lambda=99, mu=100 gives R = 1000 ms', close(A.mm1(99, 100).R, 1.0));

// Little's law  Q = R.X  must hold for every model
const models = [
  A.mm1(80, 100), A.mm1k(120, 100, 5), A.mminf(300, 100),
  A.mmc(150, 100, 2), A.mmc(300, 100, 4), A.mmck(250, 100, 3, 8),
];
for (const m of models) {
  check(`Little's law Q = R.X for ${m.model}`, close(m.Q, m.R * m.X));
}

// Probabilities must add up to 1
const sumP = (m, upTo) => { let s = 0; for (let n = 0; n <= upTo; n++) s += m.p(n); return s; };
check('M/M/1/5: sum of p(n) = 1', close(sumP(A.mm1k(120, 100, 5), 5), 1));
check('M/M/3/8: sum of p(n) = 1', close(sumP(A.mmck(250, 100, 3, 8), 8), 1));
check('M/M/2: sum of p(n) = 1 (n up to 500)', close(sumP(A.mmc(150, 100, 2), 500), 1, 1e-6));
check('M/M/inf: sum of p(n) = 1 (n up to 100)', close(sumP(A.mminf(300, 100), 100), 1, 1e-9));
check('M/M/1/5 with rho = 1: p(n) = 1/(K+1)', close(A.mm1k(100, 100, 5).p(3), 1 / 6));

// Special cases: the general model must contain the simpler ones
const compare = (nameA, a, nameB, b) => {
  const ok = ['Q', 'R', 'X', 'U', 'W', 'Qw', 'pRejet'].every((k) => close(a[k], b[k], 1e-9));
  check(`${nameA} equals ${nameB}`, ok);
};
compare('M/M/c/K with c=1', A.mmck(120, 100, 1, 5), 'M/M/1/K', A.mm1k(120, 100, 5));
compare('M/M/c with c=1', A.mmc(80, 100, 1), 'M/M/1', A.mm1(80, 100));
compare('M/M/3/K with K=3000', A.mmck(250, 100, 3, 3000), 'M/M/3', A.mmc(250, 100, 3));

// With very many servers, M/M/c behaves like M/M/infinity
const manyServers = A.mmc(300, 100, 60);
check('M/M/60 is close to M/M/inf (R = 1/mu)', close(manyServers.R, A.mminf(300, 100).R, 1e-6));


// ------------------------------------------------------------
// PART B — simulation versus theory
// ------------------------------------------------------------
const REPLICATIONS = 20;
console.log(`\nPART B — simulation versus theory (${REPLICATIONS} replications of 100000 requests each)`);
console.log('The table shows the usual 95% confidence interval. A check PASSES when the theory');
console.log('is within 4 standard errors of the simulation mean (about a 99.99% interval).');
console.log('Why so wide? This test runs ~45 checks. With a 95% rule, about 2 of them would');
console.log('fail by pure chance on a correct program. With 4 standard errors, a failure');
console.log('almost certainly means a real bug (a bias of ~0.5% or more is still caught).\n');

// Each scenario: simulator parameters + the matching theory.
const scenarios = [
  { label: 'M/M/1   lambda=60  mu=100',           sim: { lambda: 60,  mu: 100, c: 1 },            theory: A.mm1(60, 100) },
  { label: 'M/M/2   lambda=120 mu=100',           sim: { lambda: 120, mu: 100, c: 2 },            theory: A.mmc(120, 100, 2) },
  { label: 'M/M/4   lambda=300 mu=100',           sim: { lambda: 300, mu: 100, c: 4 },            theory: A.mmc(300, 100, 4) },
  { label: 'M/M/1/5 lambda=120 mu=100 (overload)', sim: { lambda: 120, mu: 100, c: 1, K: 5 },     theory: A.mm1k(120, 100, 5) },
  { label: 'M/M/3/8 lambda=250 mu=100',           sim: { lambda: 250, mu: 100, c: 3, K: 8 },      theory: A.mmck(250, 100, 3, 8) },
  { label: 'M/M/2/6 lambda=200 mu=100 (rho = 1)', sim: { lambda: 200, mu: 100, c: 2, K: 6 },      theory: A.mmck(200, 100, 2, 6) },
  { label: 'M/M/inf lambda=300 mu=100 (50 servers)', sim: { lambda: 300, mu: 100, c: 50 },        theory: A.mminf(300, 100) },
];

// Times are shown in milliseconds, other quantities as they are.
const show = (key, x) => (key === 'R' || key === 'W' ? (x * 1000).toFixed(2) + ' ms' : x.toFixed(4));

scenarios.forEach(({ label, sim, theory }, index) => {
  console.log(label);
  // A different seed per scenario: with the same seed everywhere, all scenarios would
  // share the same random draws and their errors would all point the same way.
  const runs = replicate({ ...sim, seed: 1000 * (index + 1) }, REPLICATIONS);

  const keys = ['Q', 'R', 'X', 'U', 'W', 'Qw'];
  if (sim.K !== undefined) keys.push('pRejet');       // rejection only exists for finite K

  for (const key of keys) {
    const expected = theory[key];
    if (expected === null || expected === undefined) continue;   // not defined for this model

    const values = runs.map((r) => r[key]);
    const m = mean(values);
    const hw95 = halfWidth(values, 0.95);
    const standardError = stdDev(values) / Math.sqrt(values.length);   // uncertainty on the mean
    const ok = Math.abs(m - expected) <= 4 * standardError + 1e-9;

    check(
      key.padEnd(6),
      ok,
      `theory ${show(key, expected)}  |  simulation ${show(key, m)} ± ${show(key, hw95)} (95%)`
    );
  }
  console.log('');
});

// ------------------------------------------------------------
// PART C — optimisation, and changing the load while the simulation runs
// ------------------------------------------------------------
console.log('PART C — optimisation and live parameter changes\n');

// lambda = 300, mu = 100, R <= 20 ms: 3 servers are unstable (rho = 1), 4 give R = 15.09 ms
const o1 = O.minServers({ lambda: 300, mu: 100, targets: { maxR: 0.02 } });
check('minServers: lambda=300, mu=100, R <= 20 ms gives c = 4', o1 !== null && o1.c === 4);

// The answer must meet the targets, and one server less must not.
const o2 = O.minServers({ lambda: 250, mu: 100, K: 10, targets: { maxReject: 0.01 } });
check('minServers: answer meets the rejection target',
  o2 !== null && o2.th.pRejet <= 0.01);
check('minServers: one server less does not meet it',
  o2 !== null && o2.c > 1 && A.mmck(250, 100, o2.c - 1, 10).pRejet > 0.01);

// lambda = 80, mu = 100, one server, rejection <= 1%: K = 14 (checked by hand: p(13) = 1.15%, p(14) = 0.91%)
const o3 = O.minCapacity({ lambda: 80, mu: 100, c: 1, targets: { maxReject: 0.01 } });
check('minCapacity: lambda=80, one server, rejection <= 1% gives K = 14', o3 !== null && o3.K === 14);

// Overloaded server: the rejection can never go below (rho-1)/rho = 16.7%, so 5% is impossible.
check('minCapacity: impossible target returns null',
  O.minCapacity({ lambda: 120, mu: 100, c: 1, targets: { maxReject: 0.05 } }) === null);

// setRates: change lambda in the middle of a run; after a transition, the simulation
// must match the theory of the NEW rate (M/M/1 with lambda = 60).
{
  const th = A.mm1(60, 100);
  const runs = [];
  for (let r = 0; r < 10; r++) {
    const sim = createSimulation({ lambda: 30, mu: 100, c: 1, seed: 5000 + r });
    while (sim.servedCount() < 20000) sim.step();   // first regime: lambda = 30
    sim.setRates(60, 100);                          // the load doubles while running
    while (sim.servedCount() < 25000) sim.step();   // let the system settle
    sim.resetStats();
    while (sim.servedCount() < 100000) sim.step();  // measure the new regime
    runs.push(sim.getStats());
  }
  for (const key of ['Q', 'R', 'X', 'U']) {
    const values = runs.map((x) => x[key]);
    const se = stdDev(values) / Math.sqrt(values.length);
    check(`setRates 30 -> 60: ${key} matches M/M/1 theory`,
      Math.abs(mean(values) - th[key]) <= 4 * se + 1e-9,
      `theory ${th[key].toFixed(4)}  |  simulation ${mean(values).toFixed(4)}`);
  }
}

// nextEventTime must never be in the past.
{
  const sim = createSimulation({ lambda: 50, mu: 100, c: 2, seed: 7 });
  let ok = true;
  for (let i = 0; i < 1000; i++) {
    const t = sim.nextEventTime();
    const before = sim.getState().clock;
    sim.step();
    if (t < before || sim.getState().clock !== t) ok = false;
  }
  check('nextEventTime announces exactly the time of the next step()', ok);
}

console.log('');

// ------------------------------------------------------------
console.log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
