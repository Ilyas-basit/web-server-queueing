// ============================================================
// core/simulator.js — discrete-event simulation of an M/M/c/K queue
//
// A web server with c workers (servers) and room for at most K requests
// in the system (the ones being served + the ones waiting). A request that
// arrives when K requests are already inside is REJECTED (think HTTP 503).
//   c = 1, K = Infinity  ->  M/M/1
//   c = 2, K = Infinity  ->  M/M/2
//   c = 1, K = 10        ->  M/M/1/10    etc.
//
// The engine works ONE EVENT AT A TIME through step(). That is what lets the
// dashboard animate it. A batch run is just "call step() many times".
//
// The system only changes at events (an ARRIVAL or a DEPARTURE). Between
// events nothing happens, so the clock jumps from event to event.
// ============================================================

import { makeRng, exponential } from './rng.js';

export function createSimulation({ lambda, mu, c = 1, K = Infinity, seed = 1 }) {
  const rng = makeRng(seed);

  // ---------- State of the system ----------
  let clock = 0;                                   // simulated time (seconds)
  let nextArrival = exponential(rng, lambda);      // time of the next arrival event
  const serverFinish = new Array(c).fill(Infinity); // when each server finishes (Infinity = idle)
  const serverClient = new Array(c).fill(null);     // arrival time of the client being served
  const queue = [];                                 // arrival times of the clients waiting (FIFO)

  // ---------- Statistics ----------
  // Kept in one object so resetStats() can restart them after the warm-up.
  let stats = null;
  resetStats();

  function resetStats() {
    stats = {
      startTime: clock,
      area: 0,            // integral of N(t) dt          -> Q  = area / T
      queueArea: 0,       // integral of queue length dt  -> Qw = queueArea / T
      busyArea: 0,        // integral of busy servers dt  -> U  = busyArea / (c * T)
      stateTime: [],      // stateTime[n] = time spent with exactly n clients (Markov view)
      arrivals: 0,
      rejected: 0,
      served: 0,          // departures
      sumSojourn: 0,      // sum of (departure - arrival)  -> R = sumSojourn / served
      sumWait: 0,         // sum of waiting times          -> W = sumWait / started
      started: 0,         // clients who began service
    };
  }

  // ---------- Small helpers ----------
  const busyCount = () => serverFinish.filter((f) => f !== Infinity).length;
  const inSystem = () => busyCount() + queue.length;

  // Put a client on server i. Its waiting time is (now - its arrival time).
  function startService(i, arrivedAt) {
    serverFinish[i] = clock + exponential(rng, mu);
    serverClient[i] = arrivedAt;
    stats.sumWait += clock - arrivedAt;
    stats.started++;
  }

  // ---------- One event ----------
  // Returns a description of what happened, so a dashboard can animate it.
  function step() {
    // 1. Which server finishes first? And is the next event an arrival or a departure?
    let firstServer = 0;
    for (let i = 1; i < c; i++) {
      if (serverFinish[i] < serverFinish[firstServer]) firstServer = i;
    }
    const nextDeparture = serverFinish[firstServer];
    const eventTime = Math.min(nextArrival, nextDeparture);

    // 2. Before jumping, record how long we stayed in the current state.
    //    n clients during dt seconds adds n * dt to the area under N(t).
    const dt = eventTime - clock;
    const n = inSystem();
    stats.area += n * dt;
    stats.queueArea += queue.length * dt;
    stats.busyArea += busyCount() * dt;
    stats.stateTime[n] = (stats.stateTime[n] || 0) + dt;

    // 3. Jump the clock.
    clock = eventTime;

    // 4. Handle the event.
    if (nextArrival <= nextDeparture) {
      // ---- ARRIVAL ----
      stats.arrivals++;
      nextArrival = clock + exponential(rng, lambda);   // schedule the next one

      if (n >= K) {
        stats.rejected++;                               // system full: request lost
        return { type: 'arrival', time: clock, outcome: 'rejected' };
      }
      const freeServer = serverFinish.indexOf(Infinity);
      if (freeServer !== -1) {
        startService(freeServer, clock);                // a server is free: served at once
        return { type: 'arrival', time: clock, outcome: 'served', server: freeServer };
      }
      queue.push(clock);                                // all busy: wait in the queue
      return { type: 'arrival', time: clock, outcome: 'queued' };
    }

    // ---- DEPARTURE ----
    stats.served++;
    stats.sumSojourn += clock - serverClient[firstServer];   // R_k = D_k - A_k
    serverFinish[firstServer] = Infinity;
    serverClient[firstServer] = null;
    if (queue.length > 0) {
      startService(firstServer, queue.shift());             // next waiting client takes the server
    }
    return { type: 'departure', time: clock, server: firstServer };
  }

  // ---------- Changing the load while the simulation runs ----------
  // The dashboard needs this (sliders, load scenarios). Because the exponential law
  // is memoryless, it is exact to throw away the pending random times and draw new
  // ones with the new rates: "the time until the next arrival" has the same law
  // whatever time has already passed.
  function setRates(newLambda, newMu) {
    if (newLambda !== undefined && newLambda !== lambda) {
      lambda = newLambda;
      nextArrival = clock + exponential(rng, lambda);
    }
    if (newMu !== undefined && newMu !== mu) {
      mu = newMu;
      for (let i = 0; i < c; i++) {
        if (serverFinish[i] !== Infinity) serverFinish[i] = clock + exponential(rng, mu);
      }
    }
  }

  // Time of the next event (arrival or end of a service), so that a real-time
  // animation knows how many events to process before the next screen refresh.
  function nextEventTime() {
    return Math.min(nextArrival, ...serverFinish);
  }

  // ---------- Reading the results ----------
  function getStats() {
    const T = clock - stats.startTime;                      // observation time
    const stateFraction = [];
    const lastState = Math.max(stats.stateTime.length - 1, Number.isFinite(K) ? K : 0);
    for (let n = 0; n <= lastState; n++) {
      stateFraction.push((stats.stateTime[n] || 0) / T);    // compare with p(n)
    }
    return {
      T,
      Q: stats.area / T,
      Qw: stats.queueArea / T,
      U: stats.busyArea / (c * T),
      X: stats.served / T,
      R: stats.sumSojourn / stats.served,
      W: stats.sumWait / stats.started,
      pRejet: stats.arrivals > 0 ? stats.rejected / stats.arrivals : 0,
      arrivals: stats.arrivals,
      rejected: stats.rejected,
      served: stats.served,
      stateFraction,
    };
  }

  // Snapshot of the current state, for the dashboard.
  function getState() {
    return {
      clock,
      inSystem: inSystem(),
      queueLength: queue.length,
      servers: serverFinish.map((f) => f !== Infinity),     // true = busy
    };
  }

  return {
    step, getStats, getState, resetStats, setRates, nextEventTime,
    servedCount: () => stats.served,
  };
}


// ---------- Batch run ----------
// Run until `departures` clients have been served, after discarding a
// warm-up (the beginning is not representative: the system starts empty).
export function runSimulation({ lambda, mu, c = 1, K = Infinity, seed = 1,
                                warmup = 5000, departures = 100000 }) {
  const sim = createSimulation({ lambda, mu, c, K, seed });
  while (sim.servedCount() < warmup) sim.step();    // warm-up
  sim.resetStats();                                 // start measuring from here
  while (sim.servedCount() < departures) sim.step();
  return sim.getStats();
}

// Several independent runs with different seeds (replications).
export function replicate(params, replications = 10) {
  const results = [];
  for (let r = 0; r < replications; r++) {
    results.push(runSimulation({ ...params, seed: (params.seed ?? 1) + r }));
  }
  return results;
}
