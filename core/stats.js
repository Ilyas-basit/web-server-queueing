// ============================================================
// core/stats.js — mean and confidence intervals
//
// One simulation run gives ONE random estimate. We repeat the run with
// different seeds ("replications") and look at how much the results vary.
// The course says: simulation results must come with a confidence interval.
// ============================================================

export function mean(xs) {
  return xs.reduce((sum, x) => sum + x, 0) / xs.length;
}

// Sample standard deviation (divides by n-1).
export function stdDev(xs) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / (xs.length - 1));
}

// Student-t values (two-sided) for 1 to 30 degrees of freedom.
// With n replications, degrees of freedom = n - 1.
const T_95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
const T_99 = [63.657, 9.925, 5.841, 4.604, 4.032, 3.707, 3.499, 3.355, 3.250, 3.169,
  3.106, 3.055, 3.012, 2.977, 2.947, 2.921, 2.898, 2.878, 2.861, 2.845,
  2.831, 2.819, 2.807, 2.797, 2.787, 2.779, 2.771, 2.763, 2.756, 2.750];

// Half-width of the confidence interval: the result is  mean ± halfWidth.
// level = 0.95 means "the true value is inside the interval 95% of the time".
export function halfWidth(xs, level = 0.95) {
  const df = xs.length - 1;
  const table = level === 0.99 ? T_99 : T_95;
  const fallback = level === 0.99 ? 2.576 : 1.96; // for more than 30 degrees of freedom
  const t = df <= 30 ? table[df - 1] : fallback;
  return (t * stdDev(xs)) / Math.sqrt(xs.length);
}
