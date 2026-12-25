import { useEffect, useRef, useState } from 'react';

interface Props {
  x: number[];
  xLabel: string;
  unit: string;
  before: number[];
  now: number[];
  digits: number;
  title: string;
}

const M = { left: 52, right: 14, top: 10, bottom: 34 };
const H = 200;

function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(v);
  return out;
}

/** One table row before and after the change. The table above is the data view of this chart. */
export function CurveChart({ x, xLabel, unit, before, now, digits, title }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(680);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const all = [...before, ...now];
  const pad = (Math.max(...all) - Math.min(...all)) * 0.08 || 1;
  const lo = Math.min(...all) - pad;
  const hi = Math.max(...all) + pad;
  const rising = x.every((v, i) => i === 0 || v > x[i - 1]);
  const pos = rising ? x : x.map((_, i) => i);
  const px = (i: number) => M.left + ((pos[i] - pos[0]) / (pos[pos.length - 1] - pos[0])) * (width - M.left - M.right);
  const py = (v: number) => M.top + ((hi - v) / (hi - lo)) * H;
  const path = (d: number[]) => d.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join('');
  const changed = before.some((v, i) => v !== now[i]);
  const every = Math.ceil(x.length / Math.max(2, Math.floor((width - M.left) / 56)));
  const yd = Math.max(digits, hi - lo < 5 ? 2 : 0);

  return (
    <figure className="spectrum" ref={ref} style={{ margin: 0 }}>
      <figcaption className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <strong>{title}</strong>
        {changed && <span className="legend"><span className="key-now" aria-hidden /> Modified <span className="key-before" aria-hidden /> Original</span>}
      </figcaption>
      <svg width={width} height={M.top + H + M.bottom} role="img" aria-label={`${title}: values over ${xLabel}${changed ? ', modified and original' : ''}`}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const at = e.clientX - e.currentTarget.getBoundingClientRect().left;
          setHover(x.reduce((b, _, i) => (Math.abs(px(i) - at) < Math.abs(px(b) - at) ? i : b), 0));
        }}>
        {ticks(lo, hi).map((t) => <g key={t}><line className="grid-line" x1={M.left} x2={width - M.right} y1={py(t)} y2={py(t)} /><text x={M.left - 6} y={py(t) + 4} textAnchor="end">{t.toFixed(yd)}</text></g>)}
        {x.map((v, i) => (i % every === 0 ? <text key={i} x={px(i)} y={M.top + H + 16} textAnchor="middle">{Number(v.toFixed(2))}</text> : null))}
        <text x={width - M.right} y={M.top + H + 31} textAnchor="end">{xLabel}</text>
        {changed && <path className="line before" d={path(before)} />}
        <path className="line" d={path(now)} />
        {hover !== null && <><line className="cross" x1={px(hover)} x2={px(hover)} y1={M.top} y2={M.top + H} /><circle className="dot" r={4.5} cx={px(hover)} cy={py(now[hover])} /></>}
      </svg>
      {hover !== null && (
        <div className="spectrum-tip" style={{ top: 36, left: Math.min(px(hover) + 10, width - 150) }}>
          <strong>{now[hover].toFixed(digits)} {unit}</strong>
          {changed && <span>Original {before[hover].toFixed(digits)}</span>}
          <span>{Number(x[hover].toFixed(2))} {xLabel}</span>
        </div>
      )}
    </figure>
  );
}
