'use client';
import { useEffect, useRef, useState } from 'react';

// Small dependency-free SVG charts following one spec: single y-axis, 1px solid recessive grid,
// columns <= 24px with 4px rounded data-ends, 2px lines, hover/focus tooltips, legend for 2+
// series, and a table view so no value is reachable only by hover. Labels render as React text
// (escaped), never HTML.
const H = 200, PL = 40, PR = 14, PT = 12, PB = 26;
// The SVG is drawn at its real pixel width, so 11px labels stay 11px on every screen size.
function useWidth(initial = 640) {
  const ref = useRef(null); const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w];
}
const niceMax = (v) => { if (v <= 5) return 5; const p = 10 ** Math.floor(Math.log10(v)); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
const fmt = (n) => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K' : Number(n).toLocaleString('en'));
const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en', { month: 'short', day: 'numeric' });

function Axis({ max, W }) {
  const ticks = [0, max / 2, max];
  const y = (v) => PT + (H - PT - PB) * (1 - v / max);
  return ticks.map((t) => (
    <g key={t}><line className="gl" x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} /><text x={PL - 6} y={y(t) + 4} textAnchor="end">{fmt(t)}</text></g>
  ));
}
function XLabels({ labels, xAt, W }) {
  const n = labels.length, step = Math.ceil(n / Math.max(2, Math.floor((W - PL - PR) / 64)));
  return labels.map((l, i) => ((i % step === 0 || i === n - 1) && !(i !== n - 1 && n - 1 - i < step / 2)
    ? <text key={i} x={xAt(i)} y={H - 8} textAnchor="middle">{shortDate(l)}</text> : null));
}
function TableView({ labels, series }) {
  return (
    <details style={{ margin: '6px 0 0', padding: '6px 10px', boxShadow: 'none' }}>
      <summary className="small">Show data table</summary>
      <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
        <table className="t"><thead><tr><th>Date</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
          <tbody>{labels.map((l, i) => <tr key={l}><td>{l}</td>{series.map((s) => <td key={s.name}>{fmt(s.values[i] || 0)}</td>)}</tr>)}</tbody></table>
      </div>
    </details>
  );
}

export function ColumnChart({ title, labels, values, name = 'Count', color = 'var(--s1)' }) {
  const [hov, setHov] = useState(null); const [ref, W] = useWidth();
  const n = labels.length || 1, max = niceMax(Math.max(1, ...values));
  const band = (W - PL - PR) / n, bw = Math.min(24, Math.max(2, band - 2));
  const xAt = (i) => PL + band * i + band / 2;
  const y = (v) => PT + (H - PT - PB) * (1 - v / max);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <figure className="chart-wrap" style={{ margin: 0 }} ref={ref}>
      <figcaption className="chart-title">{title} <span className="small">· total {fmt(total)}</span></figcaption>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. Total ${total}.`}>
        <Axis max={max} W={W} />
        {values.map((v, i) => {
          const x = xAt(i) - bw / 2, top = y(v), h = Math.max(0, H - PB - top), r = Math.min(4, bw / 2, h);
          const d = h <= 0 ? '' : `M${x},${H - PB} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - PB} Z`;
          return (
            <g key={i}>
              <rect className="hit" x={PL + band * i} y={PT} width={band} height={H - PT - PB} tabIndex={0}
                aria-label={`${labels[i]}: ${v}`} onPointerEnter={() => setHov(i)} onPointerLeave={() => setHov(null)} onFocus={() => setHov(i)} onBlur={() => setHov(null)} />
              {d && <path className={'bar' + (hov === i ? ' hov' : '')} d={d} fill={color} pointerEvents="none" />}
            </g>
          );
        })}
        <XLabels labels={labels} xAt={xAt} W={W} />
      </svg>
      {hov !== null && (
        <div className="tip" style={{ left: `${(xAt(hov) / W) * 100}%`, top: `${(y(values[hov]) / H) * 100}%` }}>
          <div className="tv">{fmt(values[hov])}</div><div className="small">{name} · {shortDate(labels[hov])}</div>
        </div>
      )}
      <TableView labels={labels} series={[{ name, values }]} />
    </figure>
  );
}

export function LineChart({ title, labels, series }) {
  const [hov, setHov] = useState(null); const [ref, W] = useWidth();
  const n = labels.length, max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const xAt = (i) => PL + (n <= 1 ? 0 : ((W - PL - PR) * i) / (n - 1));
  const y = (v) => PT + (H - PT - PB) * (1 - v / max);
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHov(Math.max(0, Math.min(n - 1, Math.round(((px - PL) / (W - PL - PR)) * (n - 1)))));
  };
  return (
    <figure className="chart-wrap" style={{ margin: 0 }} ref={ref}>
      <div className="row between"><figcaption className="chart-title">{title}</figcaption>
        {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}</div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}
        onPointerMove={onMove} onPointerLeave={() => setHov(null)} tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') setHov((h) => Math.min(n - 1, (h ?? -1) + 1)); if (e.key === 'ArrowLeft') setHov((h) => Math.max(0, (h ?? n) - 1)); }}
        onBlur={() => setHov(null)}>
        <Axis max={max} W={W} />
        {hov !== null && <line x1={xAt(hov)} x2={xAt(hov)} y1={PT} y2={H - PB} stroke="var(--bd2)" strokeWidth="1" />}
        {series.map((s) => (
          <g key={s.name}>
            <path d={`M${xAt(0)},${H - PB} ` + s.values.map((v, i) => `L${xAt(i)},${y(v)}`).join(' ') + ` L${xAt(n - 1)},${H - PB} Z`} fill={s.color} opacity="0.1" />
            <polyline points={s.values.map((v, i) => `${xAt(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {hov !== null && <circle cx={xAt(hov)} cy={y(s.values[hov])} r="4" fill={s.color} stroke="var(--sf-solid)" strokeWidth="2" />}
          </g>
        ))}
        <XLabels labels={labels} xAt={xAt} W={W} />
      </svg>
      {hov !== null && (
        <div className="tip" style={{ left: `${(xAt(hov) / W) * 100}%`, top: `${(PT / H) * 100 + 8}%` }}>
          <div className="small">{shortDate(labels[hov])}</div>
          {series.map((s) => <div key={s.name}><span className="tk" style={{ background: s.color }} /><span className="tv">{fmt(s.values[hov])}</span> <span className="small">{s.name}</span></div>)}
        </div>
      )}
      <TableView labels={labels} series={series} />
    </figure>
  );
}

export function Kpi({ label, value, sub }) {
  return <div className="kpi"><div className="l">{label}</div><div className="v">{value == null ? '—' : typeof value === 'number' ? fmt(value) : value}</div>{sub && <div className="d">{sub}</div>}</div>;
}
