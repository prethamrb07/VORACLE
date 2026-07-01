import { useEffect, useRef, useState, useMemo } from 'react';
import {
  forceSimulation,
  forceManyBody,
  forceLink,
  forceCenter,
  forceCollide,
  forceX,
  forceY,
} from 'd3-force';
import { FINAL_STATE_LABEL } from '../multiverse';

const baseRadius = (w) => 3 + w.sizeNorm * 8;

export default function MultiverseGraph({
  worlds,
  edges,
  stats,
  selectedId,
  onSelect,
  severityRange,
}) {
  const containerRef = useRef(null);
  const simRef = useRef(null);
  const nodesRef = useRef(new Map());
  const linksRef = useRef([]);
  const [, setTick] = useState(0);
  const [size, setSize] = useState({ w: 960, h: 660 });
  const [hovered, setHovered] = useState(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize({ w: Math.max(320, r.width), h: Math.max(420, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const sim = forceSimulation([])
      .force('charge', forceManyBody().strength(-95))
      .force('center', forceCenter(size.w / 2, size.h / 2))
      .force('x', forceX(size.w / 2).strength(0.04))
      .force('y', forceY(size.h / 2).strength(0.04))
      .force('collide', forceCollide().radius(16))
      .alphaDecay(0.025)
      .on('tick', () => {
        const pad = 26;
        for (const n of nodesRef.current.values()) {
          n.x = Math.max(pad, Math.min(size.w - pad, n.x));
          n.y = Math.max(pad, Math.min(size.h - pad, n.y));
        }
        setTick((t) => (t + 1) % 1e6);
      });
    simRef.current = sim;
    return () => sim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    sim.force('center', forceCenter(size.w / 2, size.h / 2));
    sim.force('x', forceX(size.w / 2).strength(0.04));
    sim.force('y', forceY(size.h / 2).strength(0.04));
    sim.alpha(0.25).restart();
  }, [size.w, size.h]);

  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    const map = nodesRef.current;
    // Drop stale nodes on regenerate.
    const ids = new Set(worlds.map((w) => w.id));
    for (const id of [...map.keys()]) if (!ids.has(id)) map.delete(id);
    let added = false;
    for (const w of worlds) {
      if (!map.has(w.id)) {
        map.set(w.id, {
          id: w.id,
          world: w,
          x: size.w / 2 + (Math.random() - 0.5) * 90,
          y: size.h / 2 + (Math.random() - 0.5) * 90,
        });
        added = true;
      } else {
        map.get(w.id).world = w;
      }
    }
    sim.nodes([...map.values()]);
    sim.force('collide', forceCollide().radius((n) => baseRadius(n.world) * 2.4 + 4));
    if (added) sim.alpha(0.6).restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worlds.length, worlds]);

  useEffect(() => {
    const sim = simRef.current;
    if (!sim || !edges) return;
    const map = nodesRef.current;
    const links = edges.filter((e) => map.has(e.source) && map.has(e.target)).map((e) => ({ ...e }));
    linksRef.current = links;
    sim.force(
      'link',
      forceLink(links)
        .id((d) => d.id)
        .distance((l) => 120 - l.shared * 10)
        .strength((l) => (l.sharesFirst3 ? 0.25 : 0.08)),
    );
    sim.alpha(0.5).restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges]);

  const focusId = hovered?.id ?? selectedId;
  const highlighted = useMemo(() => {
    const set = new Set();
    if (focusId != null) {
      set.add(focusId);
      const w = worlds.find((x) => x.id === focusId);
      if (w) for (const n of w.neighbors) set.add(n.id);
    }
    return set;
  }, [focusId, worlds]);

  const inFilter = (w) =>
    w.stats.totalInfectedPct >= severityRange[0] && w.stats.totalInfectedPct <= severityRange[1];

  const nodes = [...nodesRef.current.values()];
  const hoveredWorld = hovered ? worlds.find((w) => w.id === hovered.id) : null;

  return (
    <div className="graph-wrap" ref={containerRef} onClick={() => onSelect(null)}>
      <svg width={size.w} height={size.h} className="graph-svg">
        <defs>
          <filter id="starGlow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <filter id="burnGlow" x="-300%" y="-300%" width="700%" height="700%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
          <radialGradient id="coreSheen" cx="38%" cy="34%" r="65%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Edges — ethereal white, barely visible */}
        <g>
          {linksRef.current.map((l, i) => {
            if (typeof l.source !== 'object' || typeof l.target !== 'object') return null;
            const active = highlighted.has(l.source.id) && highlighted.has(l.target.id);
            const dim = focusId != null && !active;
            return (
              <line
                key={i}
                x1={l.source.x}
                y1={l.source.y}
                x2={l.target.x}
                y2={l.target.y}
                stroke="#ffffff"
                strokeWidth={active ? 0.9 + l.shared * 0.3 : 0.5 + l.shared * 0.15}
                strokeOpacity={dim ? 0.015 : active ? 0.45 : 0.05}
              />
            );
          })}
        </g>

        {/* Nodes — glowing stars */}
        <g>
          {nodes.map((n) => {
            const w = n.world;
            const visible = inFilter(w);
            const isHot = highlighted.has(w.id);
            const isSelected = selectedId === w.id;
            const isWorst = stats && stats.worst.id === w.id;
            const isBest = stats && stats.best.id === w.id;
            const isMostProbable = stats && stats.mostProbableId === w.id;

            let r = baseRadius(w);
            if (isWorst) r *= 1.5;
            else if (isBest) r *= 1.18;

            const baseOpacity = visible ? 0.5 + w.sizeNorm * 0.5 : 0.07;
            const opacity = focusId != null && !isHot && visible ? baseOpacity * 0.35 : baseOpacity;
            const haloOpacity = visible ? 0.14 + w.sizeNorm * 0.28 : 0.03;

            return (
              <g
                key={w.id}
                transform={`translate(${n.x}, ${n.y})`}
                style={{ cursor: visible ? 'pointer' : 'default' }}
                onMouseEnter={() => visible && setHovered({ id: w.id, x: n.x, y: n.y })}
                onMouseLeave={() => setHovered(null)}
                onClick={(e) => {
                  if (!visible) return;
                  e.stopPropagation(); // don't let the background handler close the panel
                  onSelect(w.id);
                }}
              >
                {/* burning halo for the worst world */}
                {isWorst && visible && (
                  <circle r={r * 2.9} fill="#ff2a1c" opacity={0.42} filter="url(#burnGlow)" />
                )}
                {/* soft colored glow (pulses) */}
                <circle
                  className="node-pulse"
                  r={r * 2.2}
                  fill={isBest ? '#d8ffe9' : w.color}
                  opacity={haloOpacity}
                  filter="url(#starGlow)"
                  style={{ animationDelay: `${(w.id % 20) * 0.2}s` }}
                />
                {/* indicator rings */}
                {isMostProbable && (
                  <circle r={r + 7} fill="none" stroke="#ffffff" strokeWidth={1} strokeDasharray="2 3" opacity={0.85} />
                )}
                {isBest && (
                  <circle r={r + 6} fill="none" stroke="#eafff2" strokeWidth={1.3} opacity={0.85} />
                )}
                {/* star body + radial sheen + hot core */}
                <circle r={r} fill={isWorst ? '#e0241a' : w.color} opacity={opacity} />
                <circle r={r} fill="url(#coreSheen)" opacity={visible ? 0.75 : 0.1} />
                <circle r={r * 0.4} fill="#ffffff" opacity={visible ? 0.9 : 0.15} />
                {/* selection / hover outline (white only) */}
                {(isSelected || isHot) && (
                  <circle
                    r={r + 3.5}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={isSelected ? 1.6 : 0.8}
                    opacity={isSelected ? 0.95 : 0.6}
                  />
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {hovered && hoveredWorld && (
        <div
          className="node-tooltip"
          style={{ left: Math.min(hovered.x + 18, size.w - 250), top: Math.max(hovered.y - 10, 8) }}
        >
          <div className="tooltip-title">{hoveredWorld.name}</div>
          <div className="tooltip-body">
            {FINAL_STATE_LABEL[hoveredWorld.finalState]}. Peak{' '}
            {hoveredWorld.stats.peakInfectionPct.toFixed(0)}% on day {hoveredWorld.stats.peakDay},{' '}
            {hoveredWorld.stats.totalInfectedPct.toFixed(0)}% ultimately infected.
          </div>
        </div>
      )}

      <div className="graph-legend">
        <div className="legend-title">Outcome Severity</div>
        <div className="legend-row"><span className="legend-swatch" style={{ background: 'var(--sev-green)' }} /> Contained</div>
        <div className="legend-row"><span className="legend-swatch" style={{ background: 'var(--sev-yellow)' }} /> Moderate</div>
        <div className="legend-row"><span className="legend-swatch" style={{ background: 'var(--sev-red)' }} /> Catastrophic</div>
        <div className="legend-sep" />
        <div className="legend-row"><span className="legend-dot-big" /> larger = more probable</div>
        <div className="legend-row"><span className="legend-ring dashed" /> most probable</div>
        <div className="legend-row"><span className="legend-ring red" /> worst&nbsp;&nbsp;<span className="legend-ring green" /> best</div>
      </div>
    </div>
  );
}
