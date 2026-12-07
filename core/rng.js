// ============================================================
// core/rng.js — random numbers
//
// "export" makes a function usable from other files, which load it
// with "import". This is the module system of modern JavaScript.
// It works the same way in Node.js and in the browser, so the future
// dashboard will import these exact files.
// ============================================================

// Math.random() can't be seeded, so two runs never give the same result.
// A simulation needs reproducibility (same seed -> same numbers), so we use
// a tiny seedable generator called mulberry32. You don't need to understand
// the bit tricks inside: it returns a function that gives a number in [0, 1)
// each time you call it.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Draw a random time from an exponential distribution with the given rate.
// (Inverse transform: if U is uniform in [0,1), then -ln(1-U)/rate is
//  exponential with mean 1/rate.)
export function exponential(rng, rate) {
  return -Math.log(1 - rng()) / rate;
}
