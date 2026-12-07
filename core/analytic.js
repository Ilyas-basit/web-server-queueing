// ============================================================
// core/analytic.js — closed-form formulas (the theory)
//
// Notation of Pr El Khadimi's course:
//   lambda : arrival rate (req/s)          mu : service rate per server (req/s)
//   rho    : load (see each model)         p(n): stationary probability of n clients
//   Q  : mean number of clients in the system (queue + servers)
//   R  : mean sojourn time (waiting + service), in seconds
//   X  : throughput (req/s)
//   U  : server utilization (fraction of time a server is busy)
//   W  : mean waiting time before service, in seconds
//   Qw : mean number of clients waiting in the queue
//   pRejet : rejection (blocking) probability
//
// Every function returns the same shape of object:
//   { model, rho, Q, R, X, U, W, Qw, pRejet, p }
// where p is a function: p(n) gives the probability of being in state n.
//
// Sources: M/M/1, M/M/1/K, M/M/inf come from the course.
//          M/M/c and M/M/c/K are standard theory NOT in the course slides
//          (the professor's brief recommends comparing M/M/1, M/M/2, M/M/c).
// ============================================================


// ---------- M/M/1 (course) ----------
// Stable only if lambda < mu.
export function mm1(lambda, mu) {
  const rho = lambda / mu;
  if (rho >= 1) throw new Error('M/M/1 instable : il faut lambda < mu');

  const Q = rho / (1 - rho);       // mean number of clients
  const X = lambda;                // stable system: output rate = input rate
  const R = Q / X;                 // Little's law Q = R.X  ->  R = 1/(mu - lambda)
  const W = R - 1 / mu;            // sojourn time minus service time
  const Qw = lambda * W;           // Little's law on the buffer only

  return {
    model: 'M/M/1', rho, Q, R, X, U: rho, W, Qw, pRejet: 0,
    p: (n) => (n < 0 ? 0 : (1 - rho) * Math.pow(rho, n)),
  };
}


// ---------- M/M/1/K (course) ----------
// One server, at most K clients in the system. Always stable.
export function mm1k(lambda, mu, K) {
  const rho = lambda / mu;
  const rhoIsOne = Math.abs(rho - 1) < 1e-12;

  const p = (n) => {
    if (n < 0 || n > K) return 0;
    if (rhoIsOne) return 1 / (K + 1);
    return ((1 - rho) * Math.pow(rho, n)) / (1 - Math.pow(rho, K + 1));
  };

  let Q = 0;
  for (let n = 0; n <= K; n++) Q += n * p(n);

  const pRejet = p(K);                // an arrival is rejected when the system is full
  const X = lambda * (1 - pRejet);    // only accepted clients get through
  const U = X / mu;                   // here U = 1 - p(0), no longer equal to rho
  const R = Q / X;                    // admitted clients (Little)
  const RT = Q / lambda;              // all arriving clients, rejected ones included
  const Qw = Q - U;                   // clients in service on average = U
  const W = Qw / X;

  return { model: `M/M/1/${K}`, rho, Q, R, RT, X, U, W, Qw, pRejet, p };
}


// ---------- M/M/infinity (course) ----------
// Unlimited servers: every client is served immediately. Always stable.
export function mminf(lambda, mu) {
  const rho = lambda / mu;

  // p(n) is a Poisson law of parameter rho: e^(-rho) * rho^n / n!
  const p = (n) => {
    if (n < 0) return 0;
    let term = Math.exp(-rho);
    for (let i = 1; i <= n; i++) term *= rho / i;
    return term;
  };

  return {
    model: 'M/M/inf', rho, Q: rho, R: 1 / mu, X: lambda,
    U: null,                 // not defined in the course for infinite servers
    W: 0, Qw: 0, pRejet: 0, p,
  };
}


// ---------- M/M/c (extension: Erlang C) ----------
// c servers, infinite queue. Stable only if rho = lambda/(c*mu) < 1.
export function mmc(lambda, mu, c) {
  const a = lambda / mu;      // offered load, in "servers"
  const rho = a / c;          // load per server
  if (rho >= 1) throw new Error(`M/M/${c} instable : il faut lambda < c*mu`);

  // sum = a^0/0! + a^1/1! + ... + a^(c-1)/(c-1)!
  // After the loop, "term" is a^c / c!  (built step by step: no huge factorials)
  let sum = 0;
  let term = 1;
  for (let k = 0; k < c; k++) {
    sum += term;
    term *= a / (k + 1);
  }
  const last = term / (1 - rho);
  const pWait = last / (sum + last);       // Erlang C: probability a client has to wait
  const p0 = 1 / (sum + last);             // probability the system is empty

  const W = pWait / (c * mu - lambda);     // mean waiting time
  const R = W + 1 / mu;
  const Qw = lambda * W;
  const Q = Qw + a;

  const p = (n) => {
    if (n < 0) return 0;
    let t = 1;
    for (let i = 1; i <= Math.min(n, c); i++) t *= a / i;
    if (n > c) t *= Math.pow(rho, n - c);
    return p0 * t;
  };

  return { model: `M/M/${c}`, rho, Q, R, X: lambda, U: rho, W, Qw, pRejet: 0, pWait, p };
}


// ---------- M/M/c/K (extension: the general model of the dashboard) ----------
// c servers, at most K clients in the system (K >= c). Always stable.
//
// This is a birth-death chain: from state n, arrivals go to n+1 at rate lambda,
// departures go to n-1 at rate min(n, c) * mu. Local balance equations:
//     lambda * p(n-1) = min(n, c) * mu * p(n)
// so p(n) = p(n-1) * a / min(n, c). We build the weights step by step,
// then divide by their sum so that the probabilities add up to 1.
export function mmck(lambda, mu, c, K) {
  if (K < c) throw new Error('M/M/c/K : il faut K >= c');
  const a = lambda / mu;

  const weights = [1];
  for (let n = 1; n <= K; n++) {
    weights.push((weights[n - 1] * a) / Math.min(n, c));
  }
  const total = weights.reduce((s, w) => s + w, 0);
  const prob = weights.map((w) => w / total);

  let Q = 0;
  let Qw = 0;
  for (let n = 0; n <= K; n++) {
    Q += n * prob[n];
    if (n > c) Qw += (n - c) * prob[n];
  }

  const pRejet = prob[K];
  const X = lambda * (1 - pRejet);
  const U = X / (c * mu);          // utilization per server
  const R = Q / X;
  const W = Qw / X;

  return {
    model: `M/M/${c}/${K}`, rho: a / c, Q, R, X, U, W, Qw, pRejet,
    p: (n) => (n >= 0 && n <= K ? prob[n] : 0),
  };
}
