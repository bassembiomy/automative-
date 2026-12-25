import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';

export interface SpectrumMarker {
  freq: number;
  label: string;
}

interface Props {
  points: { freq: number; db: number }[];
  fMax: number;
  markers?: SpectrumMarker[];
  title: string;
  /** name of a frequency, shown in the tooltip */
  nameOf?: (freq: number) => string | undefined;
}

const DB_MIN = -80;
const M = { left: 40, right: 12, bottom: 34 };
const ROW = 14;
const PLOT_H = 220;

const fmt = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f.toFixed(1)} Hz`);

/** Amplitude spectrum (dB relative to the strongest peak) with labelled rotation orders and a hover read-out. */
export function SpectrumChart({ points, fMax, markers = [], title, nameOf }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const w = width - M.left - M.right;
  const x = (f: number) => M.left + (f / fMax) * w;

  // Put each marker label on the first row where it does not touch its neighbour.
  const rowEnd: number[] = [];
  const placed = [...markers]
    .filter((m) => m.freq > 0 && m.freq <= fMax)
    .sort((a, b) => a.freq - b.freq)
    .map((m) => {
      const len = m.label.length * 6.2 + 8;
      const px = x(m.freq);
      const start = Math.min(Math.max(M.left, px - len / 2), width - len);
      let row = rowEnd.findIndex((end) => end <= start);
      if (row < 0) row = rowEnd.length;
      rowEnd[row] = start + len;
      return { ...m, px, tx: start + len / 2, row };
    });
  const top = 10 + rowEnd.length * ROW;
  const height = top + PLOT_H + M.bottom;
  const y = (d: number) => top + (Math.max(DB_MIN, Math.min(0, d)) / DB_MIN) * PLOT_H;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.freq).toFixed(1)},${y(p.db).toFixed(1)}`).join('');
  const step = fMax > 1000 ? 2000 : 50;
  const ticks = Array.from({ length: Math.floor(fMax / step) + 1 }, (_, i) => i * step);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * width;
    // Snap to the highest point within a few pixels so narrow peaks are easy to hit.
    let best: number | null = null;
    let near = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.freq) - px) < Math.abs(x(points[near].freq) - px)) near = i;
      if (Math.abs(x(p.freq) - px) <= 5 && (best === null || p.db > points[best].db)) best = i;
    });
    setHover(best ?? near);
  };
  const h = hover === null ? undefined : points[hover];
  const name = h && nameOf?.(h.freq);

  return (
    <div ref={ref} className="spectrum">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-labelledby={titleId} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        <title id={titleId}>{title}</title>
        {[0, -20, -40, -60, -80].map((d) => (
          <g key={d}>
            <line x1={M.left} x2={width - M.right} y1={y(d)} y2={y(d)} className="grid-line" />
            <text x={M.left - 6} y={y(d) + 4} textAnchor="end">{d}</text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={top + PLOT_H + 16} textAnchor="middle">{fMax > 1000 ? t / 1000 : t}</text>
        ))}
        <text x={M.left + w / 2} y={height - 3} textAnchor="middle">Frequency ({fMax > 1000 ? 'kHz' : 'Hz'})</text>
        {placed.map((m) => (
          <g key={m.label}>
            <line x1={m.px} x2={m.px} y1={8 + (m.row + 1) * ROW} y2={top + PLOT_H} className="marker-line" />
          </g>
        ))}
        {placed.map((m) => <text key={m.label} x={m.tx} y={5 + (m.row + 1) * ROW} textAnchor="middle" className="marker-text">{m.label}</text>)}
        <path d={path} className="line" />
        {h && (
          <g pointerEvents="none">
            <line x1={x(h.freq)} x2={x(h.freq)} y1={top} y2={top + PLOT_H} className="cross" />
            <circle cx={x(h.freq)} cy={y(h.db)} r={4.5} className="dot" />
          </g>
        )}
      </svg>
      {h && (
        <div className="spectrum-tip" style={{ top, left: Math.min(Math.max(0, x(h.freq) + (x(h.freq) > width / 2 ? -150 : 12)), width - 140) }}>
          <strong>{h.db.toFixed(1)} dB</strong>
          <span>{fmt(h.freq)}</span>
          {name && <span>{name}</span>}
        </div>
      )}
    </div>
  );
}
