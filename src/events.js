// ============================================================================
// STOCHASTIC EVENT SYSTEM
// ============================================================================
// Every world maintains a live probability table over all possible events.
// Each simulated day we test every not-yet-fired event against its *current*
// (modifier-adjusted) probability. When an event fires it (a) mutates the
// world's SEIR parameters and (b) shifts the probabilities of future events.
// Modifiers stack and compound; nothing is ever guaranteed, only nudged.
// ============================================================================

// Per-tier base daily probabilities (representative midpoint of the spec range).
// Per-day base rates. NOTE: these are the *initial* daily rates. A global
// "novelty decay" (see DECAY_TAU) tapers every event's probability as the
// outbreak stabilizes, so that compounding over 200 days doesn't make even
// rare catastrophes near-certain — most worlds stay mild, disasters stay rare.
const TIER = {
  veryLikely: { base: 0.06, earlyBias: true }, // routine response, concentrated early
  moderate: { base: 0.016 },
  unlikely: { base: 0.003 },
  rare: { base: 0.0003 },
  extreme: { base: 0.00003 },
};
const DECAY_TAU = 50; // global probability decay timescale (days)

// Impact = how strongly this event tends to define a world's fate (used for the
// "defining moment", world naming, and node prominence). Rough 0–10 scale.
//
// effects: applied to SEIR parameters when the event fires.
//   r0Mult       multiply current R0 multiplier (persistent)
//   r0Add        add a fixed amount to R0 (persistent)
//   r0AddRange   sample a persistent R0 addition uniformly in [lo, hi]
//   tempR0Add    add to R0 for `duration` days only (a transient spike)
//   gammaMult    multiply recovery rate (>1 = faster recovery, shorter infectious)
//
// modifiers: list of { target, add?, mult? } applied to the probability table.
//   add  = additive change in daily probability (percentage points / 100)
//   mult = multiplicative change in daily probability
// ============================================================================

const RAW_EVENTS = [
  // ---------------------------------------------------------------- VERY LIKELY
  {
    id: 'advisory', name: 'Government health advisory', tier: 'veryLikely', impact: 1,
    effects: { r0Mult: 0.97 }, nameTemplate: 'The Official Warning',
    modifiers: [{ target: 'school_closures', add: 0.04 }, { target: 'mask_mandate', add: 0.04 }],
    counterfactual: 'the public would have stayed unaware for longer, accelerating early spread',
  },
  {
    id: 'school_closures', name: 'School closures', tier: 'veryLikely', impact: 2,
    effects: { r0Mult: 0.9 }, nameTemplate: 'The Empty Classrooms',
    modifiers: [{ target: 'remote_work', add: 0.06 }],
    counterfactual: 'children would have remained vectors, raising the peak',
  },
  {
    id: 'mask_mandate', name: 'Mask mandates', tier: 'veryLikely', impact: 2,
    effects: { r0Mult: 0.85 }, nameTemplate: 'The Masked City',
    modifiers: [{ target: 'protest', add: 0.03 }, { target: 'misinformation', add: 0.03 }],
    counterfactual: 'droplet transmission would have stayed unchecked',
  },
  {
    id: 'sanitizer_shortage', name: 'Hand sanitizer shortage', tier: 'veryLikely', impact: 1,
    effects: {}, nameTemplate: 'The Empty Shelves',
    modifiers: [{ target: 'black_market', add: 0.03 }, { target: 'supply_collapse', add: 0.02 }],
    counterfactual: 'panic-buying would not have rippled through supply lines',
  },
  {
    id: 'remote_work', name: 'Remote work begins', tier: 'veryLikely', impact: 2,
    effects: { r0Mult: 0.9 }, nameTemplate: 'The Great Withdrawal',
    modifiers: [{ target: 'public_events_cancelled', add: 0.05 }],
    counterfactual: 'workplaces would have remained transmission hubs',
  },
  {
    id: 'public_events_cancelled', name: 'Public events cancelled', tier: 'veryLikely', impact: 2,
    effects: { r0Mult: 0.93 }, nameTemplate: 'The Silence of Crowds',
    modifiers: [{ target: 'superspreader', mult: 0.4 }],
    counterfactual: 'mass gatherings would have seeded explosive outbreaks',
  },
  {
    id: 'misinformation', name: 'Media misinformation spreads', tier: 'veryLikely', impact: 3,
    effects: { r0Mult: 1.05 }, nameTemplate: 'The Age of Rumor',
    modifiers: [{ target: 'mask_mandate', mult: 0.7 }, { target: 'protest', add: 0.04 }, { target: 'gov_denial', add: 0.05 }],
    counterfactual: 'public trust would have held and compliance stayed high',
  },
  {
    id: 'testing_sites', name: 'Testing sites open', tier: 'veryLikely', impact: 2,
    effects: { r0Mult: 0.96 }, nameTemplate: 'The Counting Begins',
    modifiers: [{ target: 'contact_tracing', add: 0.08 }],
    counterfactual: 'silent carriers would have gone undetected',
  },
  {
    id: 'contact_tracing', name: 'Contact tracing launched', tier: 'veryLikely', impact: 3,
    effects: { r0Mult: 0.92 }, nameTemplate: 'The Web of Names',
    modifiers: [{ target: 'lockdown', add: 0.02 }],
    counterfactual: 'chains of transmission would have spread invisibly',
  },
  {
    id: 'hospital_strain', name: 'Hospital strain reported', tier: 'veryLikely', impact: 3,
    effects: { gammaMult: 0.95 }, nameTemplate: 'The Overflowing Wards',
    modifiers: [{ target: 'lockdown', add: 0.04 }, { target: 'healthcare_strike', add: 0.05 }],
    counterfactual: 'care capacity would have absorbed the surge',
  },

  // ------------------------------------------------------------ MODERATELY LIKELY
  {
    id: 'lockdown', name: 'National lockdown', tier: 'moderate', impact: 7,
    effects: { r0Mult: 0.7 }, nameTemplate: 'The Great Lockdown',
    modifiers: [
      { target: 'black_market', add: 0.13 },
      { target: 'civil_war', add: 0.01 },
      { target: 'protest', add: 0.1 },
      { target: 'supply_collapse', add: 0.05 },
    ],
    counterfactual: 'transmission would have run unchecked through the population',
  },
  {
    id: 'travel_ban', name: 'International travel ban', tier: 'moderate', impact: 4,
    effects: { r0Mult: 0.92 }, nameTemplate: 'The Sealed Borders',
    modifiers: [{ target: 'border_closures', add: 0.2 }, { target: 'supply_collapse', add: 0.04 }],
    counterfactual: 'imported cases would have reignited outbreaks repeatedly',
  },
  {
    id: 'mutation_worse', name: 'Mutation increases R0', tier: 'moderate', impact: 6, repeatable: true,
    effects: { r0AddRange: [0.3, 0.8] }, nameTemplate: 'The Variant Surge',
    modifiers: [{ target: 'vaccine_research', add: 0.3 }, { target: 'lockdown', add: 0.15 }, { target: 'panic_gatherings', add: 0.02 }],
    counterfactual: 'the pathogen would have stayed at its original transmissibility',
  },
  {
    id: 'mutation_better', name: 'Mutation decreases R0', tier: 'moderate', impact: 5, repeatable: true,
    effects: { r0AddRange: [-0.5, -0.2] }, nameTemplate: 'The Weakening Strain',
    modifiers: [{ target: 'lockdown', mult: 0.7 }],
    counterfactual: 'the virus would have retained its full force',
  },
  {
    id: 'superspreader', name: 'Superspreader event', tier: 'moderate', impact: 5, repeatable: true,
    effects: { tempR0Add: 2.0, duration: 3 }, nameTemplate: 'The Gathering That Doomed Us',
    modifiers: [{ target: 'lockdown', add: 0.06 }, { target: 'public_events_cancelled', add: 0.08 }],
    counterfactual: 'the explosive 3-day spike in transmission would never have happened',
  },
  {
    id: 'treatment', name: 'Treatment discovered', tier: 'moderate', impact: 5,
    effects: { gammaMult: 1.3 }, nameTemplate: 'The First Medicine',
    modifiers: [{ target: 'vaccine_research', add: 0.1 }],
    counterfactual: 'the infectious period would have stayed long and deadly',
  },
  {
    id: 'healthcare_strike', name: 'Healthcare workers strike', tier: 'moderate', impact: 5,
    effects: { gammaMult: 0.85 }, nameTemplate: 'The Day the Hospitals Stopped',
    modifiers: [{ target: 'hospital_strain', add: 0.1 }, { target: 'gov_collapse', add: 0.005 }],
    counterfactual: 'hospitals would have kept patients recovering on schedule',
  },
  {
    id: 'vaccine_research', name: 'Vaccine research breakthrough', tier: 'moderate', impact: 6,
    effects: { r0Mult: 0.8 }, nameTemplate: 'The Breakthrough',
    modifiers: [{ target: 'global_cooperation', add: 0.02 }, { target: 'black_market_vaccines', add: 0.05 }],
    counterfactual: 'no immunity wall would have formed and waves would have recurred',
  },
  {
    id: 'border_closures', name: 'Border closures', tier: 'moderate', impact: 4,
    effects: { r0Mult: 0.95 }, nameTemplate: 'The Closed Gates',
    modifiers: [{ target: 'refugee_crisis', add: 0.05 }, { target: 'supply_collapse', add: 0.05 }],
    counterfactual: 'cross-border spread would have continued unabated',
  },
  {
    id: 'supply_collapse', name: 'Supply chain collapse', tier: 'moderate', impact: 5,
    effects: { gammaMult: 0.9 }, nameTemplate: 'The Empty Warehouses',
    modifiers: [{ target: 'black_market', add: 0.1 }, { target: 'famine', add: 0.02 }, { target: 'protest', add: 0.05 }],
    counterfactual: 'medical supplies would have reached the wards in time',
  },

  // ---------------------------------------------------------------------- UNLIKELY
  {
    id: 'gov_denial', name: 'Government denies outbreak', tier: 'unlikely', impact: 6,
    effects: { r0Mult: 1.2 }, nameTemplate: 'The Great Denial',
    modifiers: [{ target: 'lockdown', mult: 0.5 }, { target: 'misinformation', add: 0.4 }, { target: 'whistleblower', add: 0.05 }],
    counterfactual: 'an honest early response could have blunted the first wave',
  },
  {
    id: 'accidental_cure', name: 'Cure accidentally discovered', tier: 'unlikely', impact: 8,
    effects: { gammaMult: 2.0, r0Mult: 0.6 }, nameTemplate: 'The Lucky Accident',
    modifiers: [{ target: 'global_cooperation', add: 0.1 }],
    counterfactual: 'the disease would have run its full natural course',
  },
  {
    id: 'military_quarantine', name: 'Military enforces quarantine', tier: 'unlikely', impact: 6,
    effects: { r0Mult: 0.75 }, nameTemplate: 'The Iron Cordon',
    modifiers: [{ target: 'protest', add: 0.08 }, { target: 'civil_war', add: 0.01 }],
    counterfactual: 'movement would have continued spreading the contagion',
  },
  {
    id: 'protest', name: 'Mass protest against restrictions', tier: 'unlikely', impact: 4,
    effects: { r0Mult: 1.1 }, nameTemplate: 'The Streets Rise',
    modifiers: [{ target: 'superspreader', add: 0.05 }, { target: 'civil_war', add: 0.01 }],
    counterfactual: 'compliance would have held and the curve stayed lower',
  },
  {
    id: 'bioterror', name: 'Bioterrorism accusations', tier: 'unlikely', impact: 5,
    effects: { r0Mult: 1.05 }, nameTemplate: 'The Blame War',
    modifiers: [{ target: 'border_closures', add: 0.15 }, { target: 'civil_war', add: 0.05 }],
    counterfactual: 'international cooperation would not have fractured',
  },
  {
    id: 'religious_gatherings', name: 'Religious gatherings defy restrictions', tier: 'unlikely', impact: 4,
    effects: { tempR0Add: 1.2, duration: 4 }, nameTemplate: 'The Faithful Crowds',
    modifiers: [{ target: 'superspreader', add: 0.06 }],
    counterfactual: 'those congregations would not have become infection clusters',
  },
  {
    id: 'celebrity_death', name: 'Celebrity death sparks awareness', tier: 'unlikely', impact: 4,
    effects: { r0Mult: 0.9 }, nameTemplate: 'The Death That Woke the World',
    modifiers: [{ target: 'mask_mandate', add: 0.1 }, { target: 'lockdown', add: 0.06 }],
    counterfactual: 'public complacency would have persisted',
  },
  {
    id: 'whistleblower', name: 'Whistleblower leaks coverup', tier: 'unlikely', impact: 5,
    effects: { r0Mult: 0.95 }, nameTemplate: 'The Leak',
    modifiers: [{ target: 'gov_collapse', add: 0.04 }, { target: 'lockdown', add: 0.08 }, { target: 'gov_denial', mult: 0.4 }],
    counterfactual: 'the cover-up would have delayed action for weeks',
  },
  {
    id: 'black_market_vaccines', name: 'Black market vaccines appear', tier: 'unlikely', impact: 4,
    effects: { r0Mult: 0.97 }, nameTemplate: 'The Counterfeit Cure',
    modifiers: [{ target: 'black_market', add: 0.1 }],
    counterfactual: 'desperate citizens would not have turned to dangerous fakes',
  },
  {
    id: 'social_blackout', name: 'Social media blackout', tier: 'unlikely', impact: 4,
    effects: {}, nameTemplate: 'The Great Silence',
    modifiers: [{ target: 'misinformation', mult: 0.3 }, { target: 'contact_tracing', mult: 0.6 }],
    counterfactual: 'both rumor and coordination would have flowed freely online',
  },
  {
    id: 'black_market', name: 'Black market emerges', tier: 'unlikely', impact: 3,
    effects: { gammaMult: 0.97 }, nameTemplate: 'The Shadow Economy',
    modifiers: [{ target: 'civil_war', add: 0.04 }],
    counterfactual: 'scarce medical goods would have been distributed fairly',
  },

  // -------------------------------------------------------------------------- RARE
  {
    id: 'gov_collapse', name: 'Government collapse', tier: 'rare', impact: 9,
    effects: { r0Mult: 1.3, gammaMult: 0.85 }, nameTemplate: 'The Silent Collapse',
    modifiers: [{ target: 'healthcare_strike', add: 0.15 }, { target: 'civil_war', add: 0.06 }, { target: 'vaccine_research', mult: 0.6 }],
    counterfactual: 'a functioning state could have coordinated the response',
  },
  {
    id: 'civil_war', name: 'Civil war breaks out', tier: 'rare', impact: 9,
    effects: { r0Mult: 1.35 }, nameTemplate: 'The War Within',
    modifiers: [{ target: 'refugee_crisis', add: 0.12 }, { target: 'famine', add: 0.05 }, { target: 'gov_collapse', add: 0.05 }],
    counterfactual: 'the population would not have been driven into crowded, unsafe refuges',
  },
  {
    id: 'natural_disaster', name: 'Natural disaster displaces millions', tier: 'rare', impact: 8,
    effects: { r0Mult: 1.25, gammaMult: 0.9 }, nameTemplate: 'The Year of Ruin',
    modifiers: [{ target: 'refugee_crisis', add: 0.5 }, { target: 'supply_collapse', add: 0.3 }],
    counterfactual: 'people would have sheltered safely instead of crowding into camps',
  },
  {
    id: 'refugee_crisis', name: 'Refugee crisis overwhelms healthcare', tier: 'rare', impact: 7,
    effects: { r0Mult: 1.2, gammaMult: 0.85 }, nameTemplate: 'The Tide of the Displaced',
    modifiers: [{ target: 'famine', add: 0.3 }, { target: 'hospital_strain', add: 0.3 }],
    counterfactual: 'health systems would not have buckled under the influx',
  },
  {
    id: 'nuclear_accident', name: 'Nuclear plant accident', tier: 'rare', impact: 8,
    effects: { gammaMult: 0.85, r0Mult: 1.1 }, nameTemplate: 'The Poisoned Ground',
    modifiers: [{ target: 'refugee_crisis', add: 0.4 }, { target: 'gov_collapse', add: 0.1 }],
    counterfactual: 'one disaster would not have compounded another',
  },
  {
    id: 'famine', name: 'Famine weakens immunity', tier: 'rare', impact: 8,
    effects: { gammaMult: 0.78 }, nameTemplate: 'The Hungry Season',
    modifiers: [{ target: 'civil_war', add: 0.05 }, { target: 'refugee_crisis', add: 0.12 }],
    counterfactual: 'well-nourished bodies would have fought off infection faster',
  },
  {
    id: 'cyberattack', name: 'Cyberattack hits hospitals', tier: 'rare', impact: 6,
    effects: { gammaMult: 0.88 }, nameTemplate: 'The Dark Networks',
    modifiers: [{ target: 'contact_tracing', mult: 0.3 }, { target: 'hospital_strain', add: 0.2 }],
    counterfactual: 'hospital systems would have kept running at full capacity',
  },
  {
    id: 'volcano', name: 'Volcano eruption disrupts supply', tier: 'rare', impact: 7,
    effects: { gammaMult: 0.9 }, nameTemplate: 'The Ash Veil',
    modifiers: [{ target: 'supply_collapse', add: 0.4 }, { target: 'famine', add: 0.15 }],
    counterfactual: 'global logistics would have kept medicine flowing',
  },
  {
    id: 'tsunami', name: 'Tsunami destroys coastal healthcare', tier: 'rare', impact: 7,
    effects: { gammaMult: 0.85, r0Mult: 1.1 }, nameTemplate: 'The Drowned Coast',
    modifiers: [{ target: 'refugee_crisis', add: 0.4 }],
    counterfactual: 'coastal hospitals would have remained standing',
  },
  {
    id: 'alien_contact', name: 'Alien contact announced', tier: 'rare', impact: 8,
    effects: { tempR0Add: 2.5, duration: 5 }, nameTemplate: 'The Night the Sky Spoke',
    modifiers: [{ target: 'panic_gatherings', add: 0.3 }, { target: 'global_cooperation', add: 0.2 }, { target: 'gov_collapse', add: 0.1 }],
    counterfactual: 'the panicked crowds that gathered to look up would have stayed home',
  },

  // --------------------------------------------------------------- EXTREMELY RARE
  {
    id: 'asteroid', name: 'Asteroid impact', tier: 'extreme', impact: 10,
    effects: { r0Mult: 1.4, gammaMult: 0.7 }, nameTemplate: 'The Asteroid Winter',
    modifiers: [{ target: 'panic_gatherings', add: 0.4 }, { target: 'global_cooperation', add: 0.3 }, { target: 'gov_collapse', add: 0.2 }],
    counterfactual: 'civilization would have faced the pandemic with its infrastructure intact',
  },
  {
    id: 'ice_collapse', name: 'Antarctic ice shelf collapse', tier: 'extreme', impact: 9,
    effects: { r0Mult: 1.2, gammaMult: 0.85 }, nameTemplate: 'The Drowning World',
    modifiers: [{ target: 'refugee_crisis', add: 0.6 }, { target: 'famine', add: 0.3 }],
    counterfactual: 'coastal populations would not have been driven inland en masse',
  },
  {
    id: 'solar_flare', name: 'Solar flare wipes communications', tier: 'extreme', impact: 9,
    effects: { gammaMult: 0.85 }, nameTemplate: 'The Day the Signals Died',
    modifiers: [{ target: 'contact_tracing', mult: 0.0 }, { target: 'black_market', add: 0.2 }, { target: 'gov_collapse', add: 0.1 }],
    counterfactual: 'coordinated tracing and communication would have continued',
  },
  {
    id: 'second_pandemic', name: 'Second pandemic emerges', tier: 'extreme', impact: 10,
    effects: { r0Mult: 1.5, gammaMult: 0.8 }, nameTemplate: 'The Twin Plagues',
    modifiers: [{ target: 'gov_collapse', add: 0.2 }, { target: 'healthcare_strike', add: 0.3 }],
    counterfactual: 'a single front would have been far easier to hold',
  },
  {
    id: 'ai_cure', name: 'AI discovers cure in 48 hours', tier: 'extreme', impact: 10,
    effects: { gammaMult: 2.5, r0Mult: 0.5 }, nameTemplate: 'The Miracle Cure',
    modifiers: [{ target: 'global_cooperation', add: 0.5 }, { target: 'black_market_vaccines', mult: 0.2 }],
    counterfactual: 'the disease would have ground on for months without a cure',
  },
  {
    id: 'global_cooperation', name: 'Complete global cooperation', tier: 'extreme', impact: 9,
    effects: { r0Mult: 0.6, gammaMult: 1.2 }, nameTemplate: 'The United Dawn',
    modifiers: [{ target: 'vaccine_research', add: 0.2 }, { target: 'civil_war', mult: 0.2 }],
    counterfactual: 'fragmented national responses would have left gaps for the virus',
  },
  {
    id: 'virus_harmless', name: 'Virus mutates to harmless', tier: 'extreme', impact: 10, repeatable: false,
    effects: { r0Mult: 0.3, gammaMult: 1.6 }, nameTemplate: 'The Great Reprieve',
    modifiers: [],
    counterfactual: 'the pathogen would have remained lethal to the end',
  },
  {
    id: 'world_government', name: 'World government forms', tier: 'extreme', impact: 8,
    effects: { r0Mult: 0.7, gammaMult: 1.15 }, nameTemplate: 'The One Banner',
    modifiers: [{ target: 'global_cooperation', add: 0.4 }, { target: 'civil_war', mult: 0.3 }],
    counterfactual: 'national rivalries would have hampered the response',
  },
  {
    id: 'bunker_migration', name: 'Mass migration to bunkers', tier: 'extreme', impact: 7,
    effects: { r0Mult: 0.75 }, nameTemplate: 'The Underground Exodus',
    modifiers: [{ target: 'supply_collapse', add: 0.3 }],
    counterfactual: 'people would have remained in mixing, transmitting communities',
  },
  {
    id: 'panic_gatherings', name: 'Zombie-like symptoms, mass hysteria', tier: 'extreme', impact: 9,
    effects: { tempR0Add: 3.0, duration: 5 }, nameTemplate: 'The Hysteria',
    modifiers: [{ target: 'civil_war', add: 0.15 }, { target: 'gov_collapse', add: 0.15 }],
    counterfactual: 'mass panic would not have driven people into deadly crowds',
  },
];

// Index for fast modifier lookups.
export const EVENTS = RAW_EVENTS.map((e) => ({
  ...e,
  base: TIER[e.tier].base,
  earlyBias: !!TIER[e.tier].earlyBias,
}));
const EVENT_BY_ID = Object.fromEntries(EVENTS.map((e) => [e.id, e]));

export function eventById(id) {
  return EVENT_BY_ID[id];
}

const clampProb = (p) => Math.max(0, Math.min(0.97, p));

// Human-readable description of a fired event's realized SEIR effect.
function describeEffect(effects, realizedR0Add) {
  const parts = [];
  if (effects.r0Mult) {
    const pct = Math.round((effects.r0Mult - 1) * 100);
    parts.push(`R₀ ×${effects.r0Mult.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct}%)`);
  }
  if (realizedR0Add !== undefined) {
    parts.push(`R₀ ${realizedR0Add >= 0 ? '+' : ''}${realizedR0Add.toFixed(2)}`);
  } else if (effects.r0Add) {
    parts.push(`R₀ ${effects.r0Add >= 0 ? '+' : ''}${effects.r0Add}`);
  }
  if (effects.tempR0Add) parts.push(`R₀ +${effects.tempR0Add} for ${effects.duration || 3} days`);
  if (effects.gammaMult) {
    const pct = Math.round((effects.gammaMult - 1) * 100);
    parts.push(`recovery rate ×${effects.gammaMult.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct}%)`);
  }
  return parts.length ? parts.join(', ') : 'social/political shock with no direct epidemiological change';
}

function describeModifiers(modifiers) {
  return modifiers.map((m) => {
    const target = EVENT_BY_ID[m.target];
    const label = target ? target.name : m.target;
    if (m.mult !== undefined) {
      const pct = Math.round((m.mult - 1) * 100);
      return `${label} ×${m.mult.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct}%)`;
    }
    return `${label} ${m.add >= 0 ? '+' : ''}${Math.round(m.add * 100)}%`;
  });
}

// ---------------------------------------------------------------------------
// Run the event timeline for a single world.
// rng() is a seeded uniform [0,1) so worlds are reproducible.
// Returns the event log plus per-day R0 and recovery-rate arrays for the SEIR.
// ---------------------------------------------------------------------------
const MOD_WINDOW = 25; // days a probability boost stays relevant after its trigger
const MOD_TAU = 8; // how fast a boost decays back toward the baseline

export function simulateWorldEvents({ baseR0, baseGamma, days, rng }) {
  let r0Mult = 1;
  let r0AddPersist = 0;
  let gammaMult = 1;
  const spikes = []; // transient R0 spikes: { until, add }
  const firedOnce = new Set();

  // Probability modifiers are stored as decaying boosts keyed by target event.
  // A fired event drops boosts here; their influence fades over ~MOD_WINDOW days
  // so cascades stay plausible instead of compounding to certainty over 200 days.
  const boostsByTarget = new Map(); // id -> [{ add?, mult?, born }]
  const pushBoost = (target, b) => {
    if (!boostsByTarget.has(target)) boostsByTarget.set(target, []);
    boostsByTarget.get(target).push(b);
  };

  const eventLog = [];
  const r0ByDay = new Array(days);
  const gammaByDay = new Array(days);

  for (let day = 0; day < days; day++) {
    const activeSpike = spikes.reduce((s, sp) => (day < sp.until ? s + sp.add : s), 0);
    r0ByDay[day] = Math.max(0.05, baseR0 * r0Mult + r0AddPersist + activeSpike);
    gammaByDay[day] = Math.max(0.01, baseGamma * gammaMult);

    const novelty = Math.exp(-day / DECAY_TAU); // shocks cluster early, taper later

    for (const e of EVENTS) {
      if (!e.repeatable && firedOnce.has(e.id)) continue;

      // Sum the currently-active (decaying) probability boosts for this event.
      let addAcc = 0;
      let multAcc = 1;
      const list = boostsByTarget.get(e.id);
      if (list) {
        for (const b of list) {
          const age = day - b.born;
          if (age < 0 || age > MOD_WINDOW) continue;
          const w = Math.exp(-age / MOD_TAU);
          if (b.add !== undefined) addAcc += b.add * w;
          if (b.mult !== undefined) multAcc *= 1 + (b.mult - 1) * w;
        }
      }
      const nudged = addAcc !== 0 || Math.abs(multAcc - 1) > 1e-9;

      const effBase = e.earlyBias ? e.base * Math.exp(-day / 30) : e.base;
      const p = clampProb((effBase + addAcc) * multAcc * novelty);
      if (rng() >= p) continue;

      // Fire — apply SEIR effects.
      let realizedR0Add;
      if (e.effects.r0Mult) r0Mult *= e.effects.r0Mult;
      if (e.effects.r0Add) r0AddPersist += e.effects.r0Add;
      if (e.effects.r0AddRange) {
        const [lo, hi] = e.effects.r0AddRange;
        realizedR0Add = lo + rng() * (hi - lo);
        r0AddPersist += realizedR0Add;
      }
      if (e.effects.gammaMult) gammaMult *= e.effects.gammaMult;
      if (e.effects.tempR0Add) spikes.push({ until: day + (e.effects.duration || 3), add: e.effects.tempR0Add });

      // Fire — drop decaying probability boosts on future events.
      for (const m of e.modifiers) pushBoost(m.target, { add: m.add, mult: m.mult, born: day });

      eventLog.push({
        day,
        id: e.id,
        name: e.name,
        tier: e.tier,
        impact: e.impact,
        prob: p,
        fresh: !nudged,
        effectDesc: describeEffect(e.effects, realizedR0Add),
        modifierDescs: describeModifiers(e.modifiers),
      });

      if (!e.repeatable) firedOnce.add(e.id);
    }
  }

  return { eventLog, r0ByDay, gammaByDay };
}
