// ============================================================
// core/optimize.js — dimensioning: how many servers? how big a queue?
//
// Brief, item 6: "propose optimisation mechanisms that improve server
// performance according to traffic load". Here the mechanism is a search over
// the analytic formulas: we try c = 1, 2, 3... (or K = c, c+1, ...) and return
// the first configuration that satisfies every target. The formulas are exact
// and instant, so no simulation is needed to search.
//
// targets (all optional, in seconds / fractions):
//   maxR      : maximum mean sojourn time R
//   maxW      : maximum mean waiting time W
//   maxReject : maximum rejection probability
//   maxU      : maximum utilization per server (keeps some headroom)
// ============================================================

import * as A from './analytic.js';

// Theory for a configuration, or null when the system is unstable.
// (An infinite queue needs lambda < c * mu; a finite one is always stable.)
export function theoryFor(lambda, mu, c, K = Infinity) {
  if (Number.isFinite(K)) return A.mmck(lambda, mu, c, K);
  if (lambda >= c * mu) return null;
  return c === 1 ? A.mm1(lambda, mu) : A.mmc(lambda, mu, c);
}

// Does a theoretical result satisfy all the targets?
export function meets(th, targets = {}) {
  if (th === null) return false;
  const { maxR, maxW, maxReject, maxU } = targets;
  if (maxR !== undefined && th.R > maxR) return false;
  if (maxW !== undefined && th.W > maxW) return false;
  if (maxReject !== undefined && th.pRejet > maxReject) return false;
  if (maxU !== undefined && th.U > maxU) return false;
  return true;
}

// Smallest number of servers that meets the targets, for a given queue capacity K.
// Returns { c, th } or null if even cMax servers are not enough.
export function minServers({ lambda, mu, K = Infinity, targets, cMax = 64 }) {
  for (let c = 1; c <= cMax; c++) {
    if (Number.isFinite(K) && K < c) break;       // K counts the clients in service too
    const th = theoryFor(lambda, mu, c, K);
    if (meets(th, targets)) return { c, th };
  }
  return null;
}

// Smallest capacity K that meets the targets, for a given number of servers c.
// Returns { K, th } or null. (Beware: a bigger K lowers rejection but raises the
// waiting time, so some combinations of targets have no solution.)
export function minCapacity({ lambda, mu, c, targets, KMax = 500 }) {
  for (let K = c; K <= KMax; K++) {
    const th = theoryFor(lambda, mu, c, K);
    if (meets(th, targets)) return { K, th };
  }
  return null;
}

// "Servers needed according to the traffic load": one answer per arrival rate.
export function serversByLoad({ lambdas, mu, K = Infinity, targets, cMax = 64 }) {
  return lambdas.map((lambda) => {
    const best = minServers({ lambda, mu, K, targets, cMax });
    return { lambda, c: best ? best.c : null, th: best ? best.th : null };
  });
}
