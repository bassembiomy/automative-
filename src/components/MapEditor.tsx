import { useState, type KeyboardEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import type { CellEdit } from '../tuning/maps';
import type { MapDef } from '../tuning/types';
import { Button } from './ui';
import { CurveChart } from './CurveChart';

interface Props {
  map: MapDef;
  before: number[][];
  now: number[][];
  onEdit: (edits: CellEdit[]) => void;
}

interface Sel { r0: number; c0: number; r1: number; c1: number }

const digits = (range: number) => (range >= 200 ? 0 : range >= 20 ? 1 : range >= 2 ? 2 : 3);
const axisText = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) < 10 ? 2 : 0));

/** Table editor for one map: select cells, change them, compare with the original. */
export function MapEditor({ map, before, now, onEdit }: Props) {
  const [sel, setSel] = useState<Sel>({ r0: 0, c0: 0, r1: 0, c1: 0 });
  const [extend, setExtend] = useState(false);
  const [diff, setDiff] = useState(false);
  const [amount, setAmount] = useState('');
  const flat = now.flat();
  const lo = Math.min(...flat);
  const hi = Math.max(...flat);
  const dp = digits(hi - lo);
  const [ra, rb] = [Math.min(sel.r0, sel.r1), Math.max(sel.r0, sel.r1)];
  const [ca, cb] = [Math.min(sel.c0, sel.c1), Math.max(sel.c0, sel.c1)];
  const count = (rb - ra + 1) * (cb - ca + 1);
  const n = parseFloat(amount.replace(',', '.'));
  const delta = now.map((r, i) => r.map((v, j) => v - before[i][j]));
  const top = Math.max(1e-9, ...delta.flat().map(Math.abs));

  const pick = (r: number, c: number, more: boolean) => setSel((s) => (more ? { ...s, r1: r, c1: c } : { r0: r, c0: c, r1: r, c1: c }));
  const apply = (f: (v: number, r: number, c: number) => number) => {
    const edits: CellEdit[] = [];
    for (let row = ra; row <= rb; row++) for (let col = ca; col <= cb; col++) edits.push({ row, col, value: f(now[row][col], row, col) });
    onEdit(edits);
  };
  /** straight plane between the four corners of the selection */
  const interpolate = () => apply((_, r, c) => {
    const u = rb > ra ? (r - ra) / (rb - ra) : 0;
    const v = cb > ca ? (c - ca) / (cb - ca) : 0;
    return (1 - u) * ((1 - v) * now[ra][ca] + v * now[ra][cb]) + u * ((1 - v) * now[rb][ca] + v * now[rb][cb]);
  });
  const onKey = (e: KeyboardEvent<HTMLTableElement>) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const r = Math.min(map.rows - 1, Math.max(0, sel.r1 + step[0]));
    const c = Math.min(map.cols - 1, Math.max(0, sel.c1 + step[1]));
    pick(r, c, e.shiftKey);
    e.currentTarget.querySelector<HTMLElement>(`[data-cell="${r}-${c}"]`)?.focus();
  };

  return (
    <div className="stack">
      <div className="row map-tools">
        <input className="input mono" aria-label="Amount" placeholder="Amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Button size="sm" disabled={!Number.isFinite(n)} onClick={() => apply((v) => v * (1 + n / 100))}>Change by %</Button>
        <Button size="sm" disabled={!Number.isFinite(n)} onClick={() => apply((v) => v + n)}>Add</Button>
        <Button size="sm" disabled={!Number.isFinite(n)} onClick={() => apply(() => n)}>Set</Button>
        <Button size="sm" disabled={count < 3} onClick={interpolate}>Interpolate</Button>
        <Button size="sm" onClick={() => apply((_, r, c) => before[r][c])} icon={<RotateCcw size={14} />}>Original</Button>
        <button type="button" className="chip" aria-pressed={extend} onClick={() => setExtend((v) => !v)}>Select range</button>
        <button type="button" className="chip" aria-pressed={diff} onClick={() => setDiff((v) => !v)}>Show difference</button>
      </div>
      <p className="muted" aria-live="polite">{count} cell{count === 1 ? '' : 's'} selected. Click an axis value to select its row or column; hold Shift or use &quot;Select range&quot; for an area.</p>
      <div className="scroll-x map-scroll">
        <table className="map-table mono" aria-label={map.title} onKeyDown={onKey}>
          <thead>
            <tr>
              <th scope="col" className="corner"><button type="button" onClick={() => setSel({ r0: 0, c0: 0, r1: map.rows - 1, c1: map.cols - 1 })}>All</button></th>
              {map.x.values.map((v, c) => <th key={c} scope="col"><button type="button" onClick={() => setSel({ r0: 0, c0: c, r1: map.rows - 1, c1: c })}>{axisText(v)}</button></th>)}
            </tr>
          </thead>
          <tbody>
            {now.map((line, r) => (
              <tr key={r}>
                <th scope="row"><button type="button" onClick={() => setSel({ r0: r, c0: 0, r1: r, c1: map.cols - 1 })}>{axisText(map.y.values[r])}</button></th>
                {line.map((v, c) => {
                  const inside = r >= ra && r <= rb && c >= ca && c <= cb;
                  const d = delta[r][c];
                  const heat = diff ? Math.round((Math.abs(d) / top) * 45) : Math.round(((v - lo) / (hi - lo || 1)) * 45);
                  return (
                    <td key={c} className={`${inside ? 'sel' : ''} ${d !== 0 ? 'changed' : ''}`} style={{ background: `color-mix(in srgb, var(${diff && d < 0 ? '--sev-high' : '--accent'}) ${heat}%, var(--surface))` }}>
                      <button type="button" data-cell={`${r}-${c}`} tabIndex={r === sel.r1 && c === sel.c1 ? 0 : -1} aria-pressed={inside} onClick={(e) => pick(r, c, extend || e.shiftKey)}>
                        {diff ? (d === 0 ? '0' : `${d > 0 ? '+' : ''}${d.toFixed(dp)}`) : v.toFixed(dp)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Columns: {map.x.label}{map.x.unit && map.x.unit !== map.x.label ? ` (${map.x.unit})` : ''}. Rows: {map.y.label}{map.y.unit && map.y.unit !== map.y.label ? ` (${map.y.unit})` : ''}. Values: {map.unit || 'no unit'}. Underlined values differ from the original.</p>
      {map.cols > 1 && <CurveChart x={map.x.values} xLabel={map.x.unit || map.x.label} unit={map.unit} before={before[sel.r1]} now={now[sel.r1]} digits={dp} title={`Row ${axisText(map.y.values[sel.r1])} ${map.y.unit}`} />}
    </div>
  );
}
