import { useEffect, useRef } from 'react';
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { FINAL_STATE_LABEL } from '../multiverse';

const TIER_LABEL = {
  veryLikely: 'very likely',
  moderate: 'moderate',
  unlikely: 'unlikely',
  rare: 'rare',
  extreme: 'extreme',
};

const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : String(n));

function MiniStat({ value, label }) {
  return (
    <div className="mini-stat">
      <div className="mini-stat-value">{value}</div>
      <div className="mini-stat-label">{label}</div>
    </div>
  );
}

export default function SidePanel({ world, narrative, narrativeError, worlds, onSelect, onClose }) {
  const open = !!world;
  const scrollRef = useRef(null);

  // Reset scroll to the top whenever a different world is opened.
  useEffect(() => {
    if (world && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [world?.id]);

  return (
    <aside ref={scrollRef} className={`side-panel ${open ? 'open' : ''}`}>
      {world && (
        <div className="side-inner">
          <button className="panel-close" onClick={onClose} aria-label="Close">
            ✕
          </button>

          <div className="panel-eyebrow">{FINAL_STATE_LABEL[world.finalState]}</div>
          <h2 className="panel-title">{world.name}</h2>

          <div className="stat-grid panel-stats">
            <MiniStat value={`${world.stats.peakInfectionPct.toFixed(1)}%`} label="Peak Infected" />
            <MiniStat value={`${world.stats.totalInfectedPct.toFixed(1)}%`} label="Total Infected" />
            <MiniStat value={fmt(world.stats.deaths)} label="Est. Deaths" />
            <MiniStat value={world.stats.r0Peak.toFixed(2)} label="Peak R₀" />
            <MiniStat value={`Day ${world.stats.peakDay}`} label="Peak Day" />
            <MiniStat value={`${(world.mortalityRate * 100).toFixed(1)}%`} label="Fatality Rate" />
          </div>

          {/* Narrative */}
          <div className="panel-section">
            <div className="section-label">
              Historical Account
              {narrative?.source === 'claude' && <span className="src-badge claude">Claude</span>}
              {narrative?.source === 'local' && (
                <span
                  className="src-badge local"
                  title="The AI safety classifier declined this timeline (a known false positive on pandemic content), so it was composed locally from the simulation data."
                >
                  auto-generated
                </span>
              )}
            </div>
            {narrative ? (
              narrative.text.split(/\n\n+/).map((p, i) => (
                <p key={i} className="narrative-para">
                  {p}
                </p>
              ))
            ) : narrativeError ? (
              <p className="narrative-pending error">Narrative unavailable: {narrativeError}</p>
            ) : (
              <p className="narrative-pending">
                <span className="spinner" /> The historian is writing this timeline…
              </p>
            )}
          </div>

          {/* Outbreak curve */}
          <div className="panel-section">
            <div className="section-label">Outbreak Curve</div>
            <ResponsiveContainer width="100%" height={180}>
              <ComposedChart data={world.curve} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="panelBand" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#ffffff" stopOpacity={0.06} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="day" stroke="rgba(255,255,255,0.35)" tickLine={false} fontSize={10} />
                <YAxis
                  stroke="rgba(255,255,255,0.35)"
                  tickLine={false}
                  fontSize={10}
                  tickFormatter={(v) => `${v}%`}
                  width={40}
                />
                <Tooltip
                  contentStyle={{
                    background: '#000',
                    border: '1px solid rgba(255,255,255,0.4)',
                    borderRadius: 6,
                    fontFamily: 'Space Grotesk, sans-serif',
                    fontSize: 11,
                  }}
                  labelFormatter={(l) => `Day ${l}`}
                  formatter={(v, name) =>
                    name === 'median' ? [`${Number(v).toFixed(2)}%`, 'median'] : null
                  }
                />
                <Area dataKey="lower" stackId="b" stroke="none" fill="none" isAnimationActive={false} />
                <Area
                  dataKey="range"
                  stackId="b"
                  stroke="#ffffff"
                  strokeOpacity={0.35}
                  fill="url(#panelBand)"
                  isAnimationActive={false}
                />
                <Line
                  dataKey="median"
                  stroke="#ffffff"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Defining moment + counterfactual + likelihood */}
          <div className="panel-section">
            <div className="section-label">Defining Moment</div>
            {world.defining ? (
              <p className="panel-text">
                <strong>{world.defining.name}</strong> on day {world.defining.day} —{' '}
                {world.defining.effectDesc}.
              </p>
            ) : (
              <p className="panel-text">No single event dominated this timeline.</p>
            )}
            <p className="panel-text counterfactual">↳ {world.counterfactual}</p>
            <p className="panel-text likelihood">
              Sequence likelihood ≈ {Math.exp(world.logProb).toExponential(2)} · more probable than{' '}
              {Math.round(world.sizeNorm * 100)}% of simulated worlds
            </p>
          </div>

          {/* Event timeline */}
          <div className="panel-section">
            <div className="section-label">Event Timeline ({world.eventLog.length})</div>
            {world.eventLog.length === 0 ? (
              <p className="panel-text">No major events fired in this world.</p>
            ) : (
              <ol className="event-timeline">
                {world.eventLog.map((e, i) => (
                  <li key={i} className="event-item">
                    <span className="event-day">D{e.day}</span>
                    <div className="event-detail">
                      <div className="event-name">
                        {e.name}
                        <span className={`event-tag ${e.fresh ? 'fresh' : 'nudged'}`}>
                          {e.fresh ? 'spontaneous' : 'nudged'}
                        </span>
                        <span className="event-tier">{TIER_LABEL[e.tier]}</span>
                      </div>
                      <div className="event-effect">{e.effectDesc}</div>
                      {e.modifierDescs.length > 0 && (
                        <div className="event-mods">
                          shifted: {e.modifierDescs.join(' · ')}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* Similar worlds */}
          {world.neighbors.length > 0 && (
            <div className="panel-section">
              <div className="section-label">Most Similar Worlds</div>
              <div className="similar-worlds">
                {world.neighbors.map((n) => {
                  const nw = worlds.find((w) => w.id === n.id);
                  if (!nw) return null;
                  return (
                    <button key={n.id} className="similar-chip" onClick={() => onSelect(n.id)}>
                      <span className="similar-dot" style={{ background: nw.color }} />
                      <span className="similar-name">{nw.name}</span>
                      <span className="similar-shared">{n.shared} shared</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
