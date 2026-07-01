// ============================================================================
// STOCHASTIC SEIR MONTE CARLO (time-varying parameters)
// ============================================================================
// Discrete daily chain-binomial SEIR with day-varying R0 / recovery rate.
// Optimized for the multiverse: all runs accumulate into a flat Float32Array
// matrix, per-day percentiles are computed from typed-array columns, and the
// display curve is lightly smoothed to compensate for the reduced run count.
// ============================================================================

export const POPULATION = 1_000_000;
export const INITIAL_INFECTIOUS = 50;
export const DAYS = 200;
export const RUNS = 100; // Monte Carlo runs per world (was 300; smoothed for display)

function gaussian(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Binomial sample: exact for small n, normal approximation for large n.
function randBinomial(n, p, rng) {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (n < 40) {
    let count = 0;
    for (let i = 0; i < n; i++) if (rng() < p) count++;
    return count;
  }
  const mean = n * p;
  const sd = Math.sqrt(n * p * (1 - p));
  const x = Math.round(mean + sd * gaussian(rng));
  return x < 0 ? 0 : x > n ? n : x;
}

const DEFAULT_INCUBATION_RATE = 1 / 5; // sigma: latent -> infectious

// percentile over an already-sorted Float32Array.
function percentile(sorted, q) {
  const len = sorted.length;
  if (len === 0) return 0;
  const idx = (len - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (1 - (idx - lo)) + sorted[hi] * (idx - lo);
}

// 3-tap [0.25, 0.5, 0.25] smoothing — cleans the percentile jitter that comes
// from running 100 rather than 300 trajectories, without shifting the peak.
function smooth(arr) {
  const n = arr.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = arr[i - 1] ?? arr[i];
    const c = arr[i + 1] ?? arr[i];
    out[i] = 0.25 * a + 0.5 * arr[i] + 0.25 * c;
  }
  return out;
}

export function runWorldSEIR(r0ByDay, gammaByDay, rng, sigma = DEFAULT_INCUBATION_RATE) {
  const R = RUNS;
  const T = DAYS;
  const N = POPULATION;

  // Flat matrix: infectious[t * R + run]. One Float32Array, no per-day arrays.
  const infectious = new Float32Array((T + 1) * R);
  const attack = new Float32Array(R);
  const finalI = new Float32Array(R);

  for (let run = 0; run < R; run++) {
    let S = N - INITIAL_INFECTIOUS;
    let E = 0;
    let I = INITIAL_INFECTIOUS;
    let Rr = 0;
    infectious[run] = I; // t = 0
    for (let t = 1; t <= T; t++) {
      const gamma = gammaByDay[t - 1];
      const beta = r0ByDay[t - 1] * gamma;
      const pInfection = 1 - Math.exp((-beta * I) / N);
      const pEI = 1 - Math.exp(-sigma);
      const pIR = 1 - Math.exp(-gamma);

      const newExposed = randBinomial(S, pInfection, rng);
      const newInfectious = randBinomial(E, pEI, rng);
      const newRecovered = randBinomial(I, pIR, rng);

      S -= newExposed;
      E += newExposed - newInfectious;
      I += newInfectious - newRecovered;
      Rr += newRecovered;
      infectious[t * R + run] = I;
    }
    attack[run] = Rr / N;
    finalI[run] = I / N;
  }

  // Per-day percentiles from typed-array columns (TypedArray.sort is numeric).
  const medianRaw = new Float64Array(T + 1);
  const lowerRaw = new Float64Array(T + 1);
  const upperRaw = new Float64Array(T + 1);
  const scratch = new Float32Array(R);
  for (let t = 0; t <= T; t++) {
    const base = t * R;
    for (let run = 0; run < R; run++) scratch[run] = infectious[base + run];
    scratch.sort();
    medianRaw[t] = (percentile(scratch, 0.5) / N) * 100;
    lowerRaw[t] = (percentile(scratch, 0.1) / N) * 100;
    upperRaw[t] = (percentile(scratch, 0.9) / N) * 100;
  }

  const median = smooth(medianRaw);
  const lower = smooth(lowerRaw);
  const upper = smooth(upperRaw);

  const curve = new Array(T + 1);
  let peakPct = 0;
  let peakDay = 0;
  for (let t = 0; t <= T; t++) {
    curve[t] = { day: t, median: median[t], lower: lower[t], range: Math.max(0, upper[t] - lower[t]) };
    if (median[t] > peakPct) {
      peakPct = median[t];
      peakDay = t;
    }
  }

  attack.sort();
  finalI.sort();
  let r0Peak = 0;
  for (const r of r0ByDay) if (r > r0Peak) r0Peak = r;

  return {
    curve,
    stats: {
      peakInfectionPct: peakPct,
      totalInfectedPct: percentile(attack, 0.5) * 100,
      peakDay,
      r0Start: r0ByDay[0],
      r0Peak,
      stillActivePct: percentile(finalI, 0.5) * 100,
    },
  };
}
