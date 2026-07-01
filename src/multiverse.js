// ============================================================================
// MULTIVERSE ORCHESTRATOR
// ============================================================================
// Ties the event engine to the SEIR engine: builds each world's event timeline,
// runs its Monte Carlo outbreak, then derives the narrative-facing metadata
// (name, defining moment, counterfactual, probability score, final state) and
// the cross-world structure (similarity edges, global statistics).
// ============================================================================

import { simulateWorldEvents, eventById } from './events';
import { runWorldSEIR, DAYS, POPULATION } from './seir';

// Deterministic, fast PRNG so a given seed reproduces the same multiverse.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIER_WEIGHT = { veryLikely: 1, moderate: 2, unlikely: 3, rare: 4, extreme: 5 };

// Severity color scale: green (contained) → yellow (moderate) → red (catastrophic).
export function severityColor(totalInfectedPct) {
  const green = [52, 211, 153];
  const yellow = [251, 191, 36];
  const red = [248, 113, 113];
  const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  let rgb;
  if (totalInfectedPct <= 10) {
    rgb = green;
  } else if (totalInfectedPct < 35) {
    rgb = lerp(green, yellow, (totalInfectedPct - 10) / 25);
  } else if (totalInfectedPct < 60) {
    rgb = lerp(yellow, red, (totalInfectedPct - 35) / 25);
  } else {
    rgb = red;
  }
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function pickDefiningMoment(eventLog) {
  if (eventLog.length === 0) return null;
  let best = eventLog[0];
  let bestScore = -Infinity;
  for (const e of eventLog) {
    const score = e.impact + TIER_WEIGHT[e.tier] * 1.5;
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

function nameWorld(index, eventLog, defining, stats) {
  const fired = new Set(eventLog.map((e) => e.id));
  const has = (id) => fired.has(id);
  const label = `World-${String(index + 1).padStart(2, '0')}`;
  // A "quiet" world is one where only routine, low-impact response happened.
  const hadMajorEvent = eventLog.some((e) => e.impact >= 5);

  // Dramatic combinations take priority over the single defining moment.
  let title;
  if (has('asteroid')) title = 'The Asteroid Winter';
  else if (has('ai_cure')) title = 'The Miracle Cure';
  else if (has('virus_harmless')) title = 'The Great Reprieve';
  else if (has('second_pandemic')) title = 'The Twin Plagues';
  else if (has('civil_war') && has('famine')) title = 'The Long Dark';
  else if (has('gov_collapse') && !has('civil_war')) title = 'The Silent Collapse';
  else if ((has('global_cooperation') || has('world_government')) && stats.totalInfectedPct < 25)
    title = 'The United Dawn';
  else if (!hadMajorEvent && stats.totalInfectedPct < 25) title = 'Business As Usual';
  else if (defining) title = eventById(defining.id).nameTemplate;
  else title = 'The Quiet Outbreak';

  return { label, name: `${label}: ${title}`, title };
}

function finalState(stats) {
  if (stats.stillActivePct >= 0.5) return 'ongoing';
  if (stats.totalInfectedPct < 15) return 'contained';
  return 'burned';
}

export const FINAL_STATE_LABEL = {
  ongoing: 'Still raging at day 200',
  contained: 'Humanity contained it',
  burned: 'It burned through the population',
};

// ---------------------------------------------------------------------------
// Build one world: events → SEIR → derived metadata.
// ---------------------------------------------------------------------------
const DEFAULT_BASELINE = {
  diseaseName: 'Unknown Pathogen',
  r0: 2.5,
  incubationPeriodDays: 5,
  infectiousPeriodDays: 9,
  mortalityRate: 0.02,
};

// Fold the disease parameters into a hash so different diseases get genuinely
// different event chains (not just different severities on the same chains).
function hashBaseline(b) {
  const str = `${b.diseaseName}|${b.r0}|${b.incubationPeriodDays}|${b.infectiousPeriodDays}|${b.mortalityRate}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createWorld(index, runSeed = 1, baseline = DEFAULT_BASELINE) {
  const rng = mulberry32((runSeed * 100003 + index * 7919 + hashBaseline(baseline) + 1) >>> 0);

  // Each world starts from the user's described disease, then diverges: a ±18%
  // jitter on the baseline R0 gives genetic variety before events even fire.
  const baseR0 = Math.max(0.3, baseline.r0 * (0.82 + 0.36 * rng()));
  const baseGamma = 1 / baseline.infectiousPeriodDays;
  const sigma = 1 / baseline.incubationPeriodDays;

  const { eventLog, r0ByDay, gammaByDay } = simulateWorldEvents({
    baseR0,
    baseGamma,
    days: DAYS,
    rng,
  });

  const { curve, stats } = runWorldSEIR(r0ByDay, gammaByDay, rng, sigma);
  stats.deaths = Math.round((stats.totalInfectedPct / 100) * POPULATION * baseline.mortalityRate);

  const firedIds = eventLog.map((e) => e.id);
  const uniqueFired = [...new Set(firedIds)];
  const firstThree = uniqueFired.slice(0, 3);

  const defining = pickDefiningMoment(eventLog);
  const { label, name, title } = nameWorld(index, eventLog, defining, stats);

  // Probability score: log-product of the daily probabilities at which each
  // event actually fired. Fewer / likelier events → higher (less negative).
  let logProb = 0;
  for (const e of eventLog) logProb += Math.log(Math.max(1e-6, e.prob));

  const hasRareOrExtreme = eventLog.some((e) => e.tier === 'rare' || e.tier === 'extreme');

  const counterfactual = defining
    ? `Without "${defining.name}" on day ${defining.day}, ${eventById(defining.id).counterfactual}.`
    : 'With no major events, the outbreak followed its natural, undisturbed course.';

  return {
    id: index,
    label,
    name,
    title,
    eventLog,
    curve,
    stats,
    mortalityRate: baseline.mortalityRate,
    firedIds,
    uniqueFired,
    firstThree,
    defining,
    counterfactual,
    logProb,
    hasRareOrExtreme,
    finalState: finalState(stats),
    color: severityColor(stats.totalInfectedPct),
    // Filled in by finalizeMultiverse:
    sizeNorm: 0.5,
    neighbors: [],
  };
}

function sharedCount(a, b) {
  const setB = new Set(b.uniqueFired);
  let n = 0;
  for (const id of a.uniqueFired) if (setB.has(id)) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Cross-world structure: normalize node sizes, compute similarity edges and
// each world's nearest neighbors, and roll up global statistics.
// ---------------------------------------------------------------------------
export function finalizeMultiverse(worlds) {
  // Normalize probability → node size/brightness (1 = most probable).
  let minLog = Infinity;
  let maxLog = -Infinity;
  for (const w of worlds) {
    if (w.logProb < minLog) minLog = w.logProb;
    if (w.logProb > maxLog) maxLog = w.logProb;
  }
  const span = maxLog - minLog || 1;
  for (const w of worlds) w.sizeNorm = (w.logProb - minLog) / span;

  // Similarity edges: keep each world's top-3 neighbors (≥2 shared events).
  const edgeMap = new Map();
  for (const w of worlds) {
    const sims = [];
    for (const other of worlds) {
      if (other.id === w.id) continue;
      const shared = sharedCount(w, other);
      if (shared >= 2) sims.push({ id: other.id, shared });
    }
    sims.sort((a, b) => b.shared - a.shared);
    w.neighbors = sims.slice(0, 3);
    for (const n of w.neighbors) {
      const key = w.id < n.id ? `${w.id}-${n.id}` : `${n.id}-${w.id}`;
      const sharesFirst3 =
        worlds[n.id].firstThree.length === w.firstThree.length &&
        worlds[n.id].firstThree.every((v, i) => v === w.firstThree[i]) &&
        w.firstThree.length > 0;
      const existing = edgeMap.get(key);
      if (!existing || n.shared > existing.shared) {
        edgeMap.set(key, {
          source: w.id < n.id ? w.id : n.id,
          target: w.id < n.id ? n.id : w.id,
          shared: n.shared,
          sharesFirst3,
        });
      }
    }
  }
  const edges = [...edgeMap.values()];

  const stats = computeGlobalStats(worlds);
  return { edges, stats };
}

function computeGlobalStats(worlds) {
  if (worlds.length === 0) return null;
  const n = worlds.length;
  let avgPeak = 0;
  let worst = worlds[0];
  let best = worlds[0];
  let contained = 0;
  let rareOrExtreme = 0;
  const firstTally = {};
  const definingTally = {};

  for (const w of worlds) {
    avgPeak += w.stats.peakInfectionPct;
    if (w.stats.totalInfectedPct > worst.stats.totalInfectedPct) worst = w;
    if (w.stats.totalInfectedPct < best.stats.totalInfectedPct) best = w;
    if (w.finalState === 'contained') contained++;
    if (w.hasRareOrExtreme) rareOrExtreme++;
    const first = w.firstThree[0];
    if (first) firstTally[first] = (firstTally[first] || 0) + 1;
    if (w.defining) definingTally[w.defining.id] = (definingTally[w.defining.id] || 0) + 1;
  }
  avgPeak /= n;

  const topOf = (tally) => {
    let bestId = null;
    let bestCount = 0;
    for (const [id, c] of Object.entries(tally)) {
      if (c > bestCount) {
        bestCount = c;
        bestId = id;
      }
    }
    return bestId ? { id: bestId, name: eventById(bestId)?.name ?? bestId, count: bestCount } : null;
  };

  // Most probable world = highest log-probability sequence.
  let mostProbable = worlds[0];
  for (const w of worlds) if (w.logProb > mostProbable.logProb) mostProbable = w;

  return {
    totalWorlds: n,
    population: POPULATION,
    avgPeak,
    worst: { id: worst.id, name: worst.name, totalInfectedPct: worst.stats.totalInfectedPct },
    best: { id: best.id, name: best.name, totalInfectedPct: best.stats.totalInfectedPct },
    mostProbableId: mostProbable.id,
    mostCommonFirst: topOf(firstTally),
    mostCommonDefining: topOf(definingTally),
    pctContained: (contained / n) * 100,
    pctRareOrExtreme: (rareOrExtreme / n) * 100,
  };
}
