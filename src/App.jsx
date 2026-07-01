import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateNarrative } from './narrative';
import { extractDiseaseParams } from './extractParams';
import { createWorld, finalizeMultiverse } from './multiverse';
import { hasApiKey } from './anthropicClient';
import ParticleField from './components/ParticleField';
import MultiverseGraph from './components/MultiverseGraph';
import SidePanel from './components/SidePanel';
import StatsPanel from './components/StatsPanel';
import './App.css';

const WORLD_COUNT = 100;

const EXAMPLES = [
  'A highly contagious airborne virus with a 5 day incubation period',
  'A slow moving pathogen that attacks the immune system',
  'A measles-like childhood disease in a dense city',
  'A novel respiratory virus, moderate spread, 2% fatality',
];

export default function App() {
  const [phase, setPhase] = useState('landing'); // landing | extracting | generating | done
  const [description, setDescription] = useState('');
  const [baseline, setBaseline] = useState(null);
  const [worlds, setWorlds] = useState([]);
  const [edges, setEdges] = useState([]);
  const [stats, setStats] = useState(null);
  const [narratives, setNarratives] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [severityRange, setSeverityRange] = useState([0, 100]);
  const [progress, setProgress] = useState(0);
  const [showStats, setShowStats] = useState(false);

  const runSeedRef = useRef(0);
  const baselineRef = useRef(null);
  const narrativeInflightRef = useRef(new Set());

  // Generate the multiverse on the main thread in chunks of 10 worlds, yielding
  // between chunks so the UI stays responsive and nodes stream into the graph.
  // The engine runs in well under a second, so no Web Worker is needed — and the
  // worker proved unreliable to load in this dev setup, which is what broke it.
  const runGeneration = useCallback((bl) => {
    narrativeInflightRef.current.clear();
    runSeedRef.current += 1;
    const myRun = runSeedRef.current;
    const seed = myRun;

    setPhase('generating');
    setWorlds([]);
    setEdges([]);
    setStats(null);
    setNarratives({});
    setSelectedId(null);
    setShowStats(false);
    setProgress(0);

    const acc = [];
    let i = 0;
    const step = () => {
      if (runSeedRef.current !== myRun) return; // a newer run superseded this one
      const end = Math.min(i + 10, WORLD_COUNT);
      for (; i < end; i++) {
        try {
          acc.push(createWorld(i, seed, bl));
        } catch (err) {
          console.error('[VORACLE] world', i, 'failed to generate', err);
        }
      }
      setWorlds([...acc]);
      setProgress(acc.length);
      if (i < WORLD_COUNT) {
        setTimeout(step, 0);
        return;
      }
      const { edges, stats } = finalizeMultiverse(acc);
      setEdges(edges);
      setStats(stats);
      setWorlds([...acc]);
      setProgress(acc.length);
      setPhase('done');
    };
    step();
  }, []);

  const initialize = useCallback(async () => {
    setPhase('extracting');
    const bl = await extractDiseaseParams(description);
    baselineRef.current = bl;
    setBaseline(bl);
    runGeneration(bl);
  }, [description, runGeneration]);

  const regenerate = useCallback(() => {
    if (baselineRef.current) runGeneration(baselineRef.current);
  }, [runGeneration]);

  const newDisease = useCallback(() => {
    narrativeInflightRef.current.clear();
    runSeedRef.current += 1; // cancel any in-flight chunked generation
    setPhase('landing');
    setSelectedId(null);
    setShowStats(false);
  }, []);

  const selectedWorld = useMemo(
    () => worlds.find((w) => w.id === selectedId) ?? null,
    [worlds, selectedId],
  );

  // Generate the clicked world's narrative on demand (Claude, with local
  // fallback). Resolves the selected world immediately rather than waiting in a
  // queue, and never re-requests one already done or in flight.
  useEffect(() => {
    if (selectedId == null) return;
    if (narratives[selectedId] || narrativeInflightRef.current.has(selectedId)) return;
    const world = worlds.find((w) => w.id === selectedId);
    if (!world) return;
    narrativeInflightRef.current.add(selectedId);
    generateNarrative(world)
      .then((result) => setNarratives((prev) => ({ ...prev, [selectedId]: result })))
      .finally(() => narrativeInflightRef.current.delete(selectedId));
  }, [selectedId, worlds, narratives]);
  // Narratives always resolve (Claude or local fallback), so no error state.
  const selectedNarrative = selectedId != null ? narratives[selectedId] : undefined;
  const selectedNarrativeError = undefined;

  // ---- Landing / input screen ----
  if (phase === 'landing' || phase === 'extracting') {
    const busy = phase === 'extracting';
    return (
      <div className="app voracle">
        <ParticleField />
        <div className="landing">
          <h1 className="brand-title">VORACLE</h1>
          <p className="brand-sub">
            Pandemic multiverse engine — describe a disease, witness a hundred futures.
          </p>

          <div className="landing-form">
            <textarea
              className="landing-input"
              placeholder="Describe a disease scenario in plain English…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={busy}
              rows={2}
            />
            <div className="landing-examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} className="chip" onClick={() => setDescription(ex)} disabled={busy} type="button">
                  {ex}
                </button>
              ))}
            </div>
            <button
              className="btn primary init-btn"
              onClick={initialize}
              disabled={busy || !description.trim()}
              type="button"
            >
              {busy ? (
                <>
                  <span className="spinner" /> ANALYZING PATHOGEN…
                </>
              ) : (
                'INITIALIZE SIMULATION'
              )}
            </button>
            {!hasApiKey && (
              <p className="landing-note">
                No API key detected — simulation runs with estimated defaults; add{' '}
                <code>VITE_ANTHROPIC_API_KEY</code> for AI parameter extraction and narratives.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---- Simulation view ----
  return (
    <div className="app voracle">
      <ParticleField />

      <header className="hud">
        <div className="hud-left">
          <span className="hud-brand">VORACLE</span>
          {baseline && (
            <span className="hud-disease">
              {baseline.diseaseName}
              <span className="hud-params">
                R₀ {baseline.r0.toFixed(1)} · inc {baseline.incubationPeriodDays}d · inf{' '}
                {baseline.infectiousPeriodDays}d · CFR {(baseline.mortalityRate * 100).toFixed(1)}%
              </span>
            </span>
          )}
        </div>

        <div className="hud-right">
          {phase === 'generating' ? (
            <span className="hud-status">
              <span className="spinner" /> {progress}/{WORLD_COUNT}
            </span>
          ) : (
            <>
              <div className="severity-filter">
                <span className="sf-label">
                  filter {severityRange[0]}–{severityRange[1]}%
                </span>
                <div className="slider-row">
                  <input type="range" min={0} max={100} value={severityRange[0]}
                    onChange={(ev) => setSeverityRange(([, hi]) => [Math.min(+ev.target.value, hi), hi])} />
                  <input type="range" min={0} max={100} value={severityRange[1]}
                    onChange={(ev) => setSeverityRange(([lo]) => [lo, Math.max(+ev.target.value, lo)])} />
                </div>
              </div>
              <button className="btn" onClick={() => setShowStats((s) => !s)} type="button">STATS</button>
              <button className="btn" onClick={regenerate} type="button">REGENERATE</button>
              <button className="btn" onClick={newDisease} type="button">NEW DISEASE</button>
            </>
          )}
        </div>
      </header>

      <main className="stage">
        <MultiverseGraph
          worlds={worlds}
          edges={edges}
          stats={stats}
          selectedId={selectedId}
          onSelect={setSelectedId}
          severityRange={severityRange}
        />
      </main>

      {showStats && (
        <div className="stats-overlay">
          <StatsPanel stats={stats} generated={worlds.length} total={WORLD_COUNT} onClose={() => setShowStats(false)} />
        </div>
      )}

      <SidePanel
        world={selectedWorld}
        narrative={selectedNarrative}
        narrativeError={selectedNarrativeError}
        worlds={worlds}
        onSelect={setSelectedId}
        onClose={() => setSelectedId(null)}
      />
    </div>
  );
}
