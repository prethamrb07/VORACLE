export default function StatsPanel({ stats, generated, total, onClose }) {
  return (
    <div className="stats-panel panel">
      <div className="stats-head">
        <div className="panel-label">Multiverse Statistics</div>
        {onClose && (
          <button className="panel-close stats-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        )}
      </div>

      <div className="stats-progress">
        <span className="stats-count">{generated}</span>
        <span className="stats-of"> / {total} worlds generated</span>
      </div>

      {stats ? (
        <div className="stats-list">
          <StatRow label="Avg. peak infection" value={`${stats.avgPeak.toFixed(1)}%`} />
          <StatRow
            label="Worst world"
            value={`${stats.worst.totalInfectedPct.toFixed(0)}% infected`}
            sub={stats.worst.name}
          />
          <StatRow
            label="Best world"
            value={`${stats.best.totalInfectedPct.toFixed(0)}% infected`}
            sub={stats.best.name}
          />
          <StatRow
            label="Most common first event"
            value={stats.mostCommonFirst ? `${stats.mostCommonFirst.count}×` : '—'}
            sub={stats.mostCommonFirst?.name}
          />
          <StatRow
            label="Most common defining event"
            value={stats.mostCommonDefining ? `${stats.mostCommonDefining.count}×` : '—'}
            sub={stats.mostCommonDefining?.name}
          />
          <StatRow label="Humanity contained it" value={`${stats.pctContained.toFixed(0)}%`} />
          <StatRow label="Rare/extreme event occurred" value={`${stats.pctRareOrExtreme.toFixed(0)}%`} />
        </div>
      ) : (
        <div className="stats-hint">Statistics finalize once all worlds are generated.</div>
      )}
    </div>
  );
}

function StatRow({ label, value, sub }) {
  return (
    <div className="stat-row">
      <div className="stat-row-label">{label}</div>
      <div className="stat-row-value">{value}</div>
      {sub && <div className="stat-row-sub">{sub}</div>}
    </div>
  );
}
