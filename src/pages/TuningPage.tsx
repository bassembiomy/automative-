import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChartSpline, Cpu, Download, FileText, FlaskConical, FolderOpen, Redo2, Search, Undo2, Wand2 } from 'lucide-react';
import { useDiagnostics } from '../state/DiagnosticContext';
import { Button, Card, EmptyState, Notice, Spinner } from '../components/ui';
import { MapEditor } from '../components/MapEditor';
import { CYLINDERS, planTune, type EngineKind, type EngineProfile, type Goal, type TunePlan } from '../tuning/autotune';
import { detectChecksum } from '../tuning/checksum';
import { demoCalibration } from '../tuning/demo';
import { findMaps } from '../tuning/finder';
import { compareMaps, editMap, linear, readMap } from '../tuning/maps';
import { change, exportFile, MAX_FILE, newProject, redo, report, undo, type Project } from '../tuning/project';
import { ROLE_LABELS, type MapDef, type Role } from '../tuning/types';
import { parseXdf } from '../tuning/xdf';

/** Survives page changes inside the app, so that a visit to another page does not lose the work. */
let session: Project | null = null;

interface EngineForm { kind: EngineKind; cylinders: string; displacement: string; torque: string; power: string; gearbox: string; octane: '95' | '98'; goal: Goal }
const ENGINE: EngineForm = { kind: 'turbo', cylinders: '4', displacement: '', torque: '', power: '', gearbox: '', octane: '95', goal: 'mild' };
const DEMO: EngineForm = { ...ENGINE, displacement: '1.4', torque: '250', power: '110', octane: '98', goal: 'stage1' };

const num = (t: string) => parseFloat(t.replace(',', '.'));
const toProfile = (f: EngineForm): EngineProfile => ({ kind: f.kind, cylinders: Number(f.cylinders), displacement: num(f.displacement), torque: num(f.torque), power: num(f.power), gearboxTorque: num(f.gearbox) > 0 ? num(f.gearbox) : undefined, octane: Number(f.octane) as 95 | 98 });

function save(name: string, parts: BlobPart[], type: string) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function TuningPage() {
  const dx = useDiagnostics();
  const [p, setP] = useState<Project | null>(session);
  const [active, setActive] = useState<string | null>(session?.maps[0]?.id ?? null);
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState<EngineForm>(ENGINE);
  const [plan, setPlan] = useState<TunePlan | null>(null);
  const [useCodes, setUseCodes] = useState(true);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [identity, setIdentity] = useState<{ label: string; value: string }[] | null>(null);
  const [range, setRange] = useState({ start: '0', length: '8000' });
  const [progress, setProgress] = useState<number | null>(null);
  const [scale, setScale] = useState({ factor: '1', offset: '0', unit: '' });
  const binRef = useRef<HTMLInputElement>(null);
  const xdfRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const dirty = !!p && p.data !== p.original;

  useEffect(() => { session = p; }, [p]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const connected = dx.status === 'connected';
  const codes = connected && dx.scan ? [...dx.scan.stored, ...dx.scan.pending].map((c) => c.code) : [];
  const set = (f: Partial<EngineForm>) => { setForm((s) => ({ ...s, ...f })); setPlan(null); };
  const fail = (e: unknown) => setMsg({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
  const load = (next: Project) => {
    if (dirty && !window.confirm('Discard the changes in the current file?')) return;
    setP(next);
    setActive(next.maps[0]?.id ?? null);
    setPlan(null);
    setMsg(null);
  };
  const openBin = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_FILE || file.size < 256) return setMsg({ kind: 'err', text: 'The file must be between 256 bytes and 16 MB.' });
    const data = new Uint8Array(await file.arrayBuffer());
    // Intel HEX and S-record files are text and would be edited at the wrong place.
    if (/^(:[0-9A-F]{8}|S0)/i.test(String.fromCharCode(...data.subarray(0, 12)))) return setMsg({ kind: 'err', text: 'This is a HEX or S19 text file. Convert it to a binary (.bin) first.' });
    load(newProject(file.name, data));
  };
  const openXdf = async (file?: File) => {
    if (!file || !p) return;
    try {
      const r = parseXdf(await file.text(), p.original);
      setP({ ...p, maps: r.maps, definition: r.name });
      setActive(r.maps[0].id);
      setPlan(null);
      setMsg({ kind: r.skipped.length ? 'warn' : 'ok', text: `${r.name}: ${r.maps.length} maps loaded.${r.skipped.length ? ` ${r.skipped.length} skipped, for example "${r.skipped[0].title}": ${r.skipped[0].reason}.` : ''} Check that the values look plausible: a definition for another software version shows nonsense.` });
    } catch (e) { fail(e); }
  };
  const openDemo = () => {
    const d = demoCalibration();
    load({ ...newProject('demo-1.4-turbo.bin', d.data), maps: d.maps, simulated: true });
    setForm(DEMO);
  };
  const find = () => {
    if (!p) return;
    const maps = findMaps(p.original);
    setP({ ...p, maps });
    setActive(maps[0]?.id ?? null);
    setPlan(null);
    setMsg(maps.length ? { kind: 'warn', text: `${maps.length} candidates found. Their purpose and scale are unknown: assign them only when you are sure what they are.` } : { kind: 'warn', text: 'No map candidates were found. Compressed or encrypted files show none; load a definition file instead.' });
  };
  const readEcu = async () => {
    const start = parseInt(range.start, 16);
    const length = parseInt(range.length, 16);
    if (!(start >= 0) || !(length >= 256) || length > MAX_FILE) return setMsg({ kind: 'err', text: 'Enter start and length as hexadecimal numbers; the length must be at least 100.' });
    abort.current = new AbortController();
    setProgress(0);
    const { signal } = abort.current;
    const data = await dx.request('Could not read the engine computer', (s) => s.readMemory(start, length, (n) => { if (!signal.aborted) setProgress(n / length); }, signal));
    setProgress(null);
    if (!data) return;
    const demo = demoCalibration();
    const isDemo = dx.info?.transport === 'simulator' && start === 0 && length === demo.data.length;
    load({ ...newProject(`ecu-${range.start}-${range.length}.bin`, data), maps: isDemo ? demo.maps : [], simulated: dx.info?.transport === 'simulator' });
    if (isDemo) setForm(DEMO);
  };

  const map = p?.maps.find((m) => m.id === active) ?? null;
  const update = (m: MapDef) => { if (p) { setP({ ...p, maps: p.maps.map((x) => (x.id === m.id ? m : x)) }); setPlan(null); } };
  const applyScale = () => {
    if (!map) return;
    const factor = num(scale.factor);
    const offset = num(scale.offset);
    if (!factor || !Number.isFinite(factor) || !Number.isFinite(offset)) return setMsg({ kind: 'err', text: 'Factor and offset must be numbers, and the factor cannot be 0.' });
    update({ ...map, unit: scale.unit, format: linear(map.format.bits, factor, offset, { signed: map.format.signed, little: map.format.little }) });
  };
  const changes = p ? compareMaps(p.original, p.data, p.maps) : [];
  const checksum = p ? detectChecksum(p.original) : undefined;
  const changedIds = new Set(changes.map((c) => c.map.id));
  const base = p?.name.replace(/\.[^.]+$/, '') ?? '';

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Tuning studio</h1>
          <p>Open an engine calibration file, edit its maps or build a tune within the limits of your engine, and save the result.</p>
        </div>
        {p && (
          <div className="actions">
            <Button className="icon-btn" aria-label="Undo" disabled={!p.undo.length} onClick={() => setP(undo(p))} icon={<Undo2 size={16} />} />
            <Button className="icon-btn" aria-label="Redo" disabled={!p.redo.length} onClick={() => setP(redo(p))} icon={<Redo2 size={16} />} />
            <Button onClick={() => save(`${base}-original.bin`, [p.original as BlobPart], 'application/octet-stream')} icon={<Download size={16} />}>Original</Button>
            <Button variant="primary" disabled={!dirty} onClick={() => save(`${base}-modified.bin`, [exportFile(p).data as BlobPart], 'application/octet-stream')} icon={<Download size={16} />}>Save modified file</Button>
          </div>
        )}
      </div>

      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <div className="grid cols-2">
        <Card>
          <h2>1. Calibration file</h2>
          <input ref={binRef} type="file" className="sr-only" tabIndex={-1} aria-label="Calibration file" onChange={(e) => { void openBin(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={xdfRef} type="file" accept=".xdf,.xml" className="sr-only" tabIndex={-1} aria-label="Definition file" onChange={(e) => { void openXdf(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="row">
            <Button variant={p ? 'default' : 'primary'} onClick={() => binRef.current?.click()} icon={<FolderOpen size={16} />}>Open file (.bin)</Button>
            <Button onClick={openDemo} icon={<FlaskConical size={16} />}>Demo file</Button>
          </div>
          {p && (
            <>
              <dl className="kv" style={{ margin: '16px 0' }}>
                <dt>File</dt><dd style={{ overflowWrap: 'anywhere' }}>{p.name}, {(p.original.length / 1024).toFixed(0)} KB</dd>
                <dt>Definition</dt><dd>{p.definition ?? (p.maps.length ? (p.maps[0].source === 'finder' ? 'Candidates from the file' : 'Built in (demo)') : 'None')}</dd>
                <dt>Checksum</dt><dd>{checksum ? `${checksum.name}, corrected when saving` : 'Not recognised: your flashing tool must correct it'}</dd>
              </dl>
              <div className="row">
                <Button onClick={() => xdfRef.current?.click()} icon={<FileText size={16} />}>Load definition (XDF)</Button>
                <Button onClick={find} icon={<Search size={16} />}>Find maps</Button>
              </div>
            </>
          )}
          {p?.simulated && <div style={{ marginTop: 12 }}><Notice>This is an invented practice file. Never write it to a car.</Notice></div>}
        </Card>
        <Card>
          <h2>Read from the car</h2>
          {!connected ? <p className="muted">Connect an adapter to read the software numbers and, on unlocked engine computers, the file. <Link to="/connect">Connect</Link></p> : (
            <div className="stack">
              <div className="row">
                <Button disabled={dx.busy !== null} icon={<Cpu size={16} />} onClick={() => void dx.request('Could not identify the engine computer', (s) => s.readEcuIdentity()).then((r) => r && setIdentity(r))}>Read software numbers</Button>
              </div>
              {identity && (identity.length ? <dl className="kv">{identity.map((i) => <div key={i.label + i.value} className="contents"><dt>{i.label}</dt><dd className="mono" style={{ overflowWrap: 'anywhere' }}>{i.value}</dd></div>)}</dl> : <p className="muted">The engine computer reports no software numbers.</p>)}
              <div className="vib-form">
                <div className="field"><label htmlFor="t-start">Start address (hex)</label><input id="t-start" className="input mono" value={range.start} onChange={(e) => setRange({ ...range, start: e.target.value })} /></div>
                <div className="field"><label htmlFor="t-len">Length (hex)</label><input id="t-len" className="input mono" value={range.length} onChange={(e) => setRange({ ...range, length: e.target.value })} /></div>
              </div>
              <div className="row">
                <Button disabled={dx.busy !== null} onClick={() => void readEcu()} icon={progress !== null ? <Spinner size={16} /> : <Download size={16} />}>Read file</Button>
                {progress !== null && <><span className="mono">{Math.round(progress * 100)} %</span><Button size="sm" onClick={() => abort.current?.abort()}>Cancel</Button></>}
              </div>
              <p className="muted">Most cars since about 2005 lock this function. Then read the file with a professional flash tool and open it here. This app does not write to the engine computer.</p>
            </div>
          )}
        </Card>
      </div>

      {!p ? (
        <EmptyState icon={<ChartSpline size={28} />} title="No file open">Open a calibration file or start with the demo file.</EmptyState>
      ) : (
        <>
          <Card>
            <h2>2. Automatic tune</h2>
            <div className="tune-form">
              <div className="field"><label htmlFor="t-kind">Engine</label>
                <select id="t-kind" className="select" value={form.kind} onChange={(e) => set({ kind: e.target.value as EngineKind })}><option value="turbo">Petrol, turbo</option><option value="na">Petrol, no turbo</option><option value="diesel">Turbo diesel</option></select></div>
              <div className="field"><label htmlFor="t-cyl">Cylinders</label>
                <select id="t-cyl" className="select" value={form.cylinders} onChange={(e) => set({ cylinders: e.target.value })}>{CYLINDERS.map((c) => <option key={c}>{c}</option>)}</select></div>
              <div className="field"><label htmlFor="t-disp">Displacement (L)</label><input id="t-disp" className="input mono" inputMode="decimal" value={form.displacement} onChange={(e) => set({ displacement: e.target.value })} /></div>
              <div className="field"><label htmlFor="t-nm">Factory torque (Nm)</label><input id="t-nm" className="input mono" inputMode="decimal" value={form.torque} onChange={(e) => set({ torque: e.target.value })} /></div>
              <div className="field"><label htmlFor="t-kw">Factory power (kW)</label><input id="t-kw" className="input mono" inputMode="decimal" value={form.power} onChange={(e) => set({ power: e.target.value })} /></div>
              <div className="field"><label htmlFor="t-gb">Gearbox limit (Nm)</label><input id="t-gb" className="input mono" inputMode="decimal" placeholder="If known" value={form.gearbox} onChange={(e) => set({ gearbox: e.target.value })} /></div>
              {form.kind !== 'diesel' && <div className="field"><label htmlFor="t-ron">Fuel</label>
                <select id="t-ron" className="select" value={form.octane} onChange={(e) => set({ octane: e.target.value as '95' | '98' })}><option value="95">95 octane</option><option value="98">98 octane</option></select></div>}
              <div className="field"><label htmlFor="t-goal">Goal</label>
                <select id="t-goal" className="select" value={form.goal} onChange={(e) => set({ goal: e.target.value as Goal })}><option value="mild">Mild</option><option value="stage1">Stage 1</option></select></div>
            </div>
            {codes.length > 0 && <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={useCodes} onChange={(e) => { setUseCodes(e.target.checked); setPlan(null); }} /><span>The file belongs to the connected car: check its stored faults first</span></label>}
            <div className="row" style={{ marginTop: 16 }}>
              <Button variant="primary" icon={<Wand2 size={16} />} onClick={() => setPlan(planTune(p.original, p.maps, toProfile(form), form.goal, useCodes ? codes : []))}>Calculate tune</Button>
            </div>
            {plan && (
              <div className="stack" style={{ marginTop: 16 }} aria-live="polite">
                {plan.blockers.length > 0 && <Notice kind="err"><strong>No tune was made.</strong><ul className="steps">{plan.blockers.map((b) => <li key={b}>{b}</li>)}</ul></Notice>}
                {plan.warnings.length > 0 && <Notice kind="warn"><ul className="steps">{plan.warnings.map((b) => <li key={b}>{b}</li>)}</ul></Notice>}
                {plan.ok && (
                  <>
                    <div className="scroll-x"><table className="tbl">
                      <thead><tr><th>Estimate</th><th>Factory</th><th>Tuned</th></tr></thead>
                      <tbody>
                        <tr><td>Torque</td><td>{Math.round(plan.before.torque)} Nm</td><td><strong>{Math.round(plan.after.torque)} Nm</strong></td></tr>
                        <tr><td>Power</td><td>{Math.round(plan.before.power)} kW ({Math.round(plan.before.power * 1.35962)} hp)</td><td><strong>{Math.round(plan.after.power)} kW ({Math.round(plan.after.power * 1.35962)} hp)</strong></td></tr>
                        <tr><td>Mean cylinder pressure</td><td>{plan.before.bmep.toFixed(1)} bar</td><td>{plan.after.bmep.toFixed(1)} bar</td></tr>
                      </tbody>
                    </table></div>
                    <p className="muted">Limited by: {plan.limitedBy}. The figures are calculated, not measured.</p>
                    <ul className="steps">{plan.steps.map((s) => <li key={s.map.id}><strong>{s.map.title}</strong>: {s.text}</li>)}</ul>
                    <div className="row">
                      <Button variant="primary" onClick={() => { setP(change(p, plan.data!)); setPlan(null); setMsg({ kind: 'ok', text: 'The tune is in the file. Check every changed map below, then save it. Undo brings back the previous state.' }); }}>Apply to file</Button>
                      {dirty && <span className="muted">Replaces the current changes. Undo is possible.</span>}
                    </div>
                  </>
                )}
              </div>
            )}
            <p className="muted" style={{ marginTop: 12 }}>Emission control, fault monitoring and protection maps are never changed automatically. More power can affect warranty, insurance and road approval.</p>
          </Card>

          <Card>
            <h2>3. Maps</h2>
            {p.maps.length === 0 ? <p className="muted">Load the definition file for this software version, or let the app look for candidates with &quot;Find maps&quot;.</p> : (
              <div className="tune-maps">
                <div>
                  <input className="input" aria-label="Filter maps" placeholder={`Filter ${p.maps.length} maps`} value={filter} onChange={(e) => setFilter(e.target.value)} />
                  <ul className="map-list">
                    {p.maps.filter((m) => `${m.title} ${ROLE_LABELS[m.role]}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 300).map((m) => (
                      <li key={m.id}><button type="button" aria-current={m.id === active} onClick={() => setActive(m.id)}>
                        <span>{m.title}</span>
                        <small className="muted">{ROLE_LABELS[m.role]}, {m.rows} x {m.cols}{changedIds.has(m.id) ? ', changed' : ''}</small>
                      </button></li>
                    ))}
                  </ul>
                </div>
                {map && (
                  <div className="stack" style={{ minWidth: 0 }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <h3 style={{ textTransform: 'none', letterSpacing: 0 }}>{map.title} <span className="muted mono">0x{map.address.toString(16).toUpperCase()}</span></h3>
                      <div className="field"><label htmlFor="t-role">Purpose</label>
                        <select id="t-role" className="select" value={map.role} onChange={(e) => update({ ...map, role: e.target.value as Role })}>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                    </div>
                    {map.description && <p className="muted">{map.description}</p>}
                    {!map.format.scaled && (
                      <div className="row">
                        <span className="muted">Raw values. Real value = raw x</span>
                        <input className="input mono short" aria-label="Factor" value={scale.factor} onChange={(e) => setScale({ ...scale, factor: e.target.value })} />
                        <span className="muted">+</span>
                        <input className="input mono short" aria-label="Offset" value={scale.offset} onChange={(e) => setScale({ ...scale, offset: e.target.value })} />
                        <input className="input short" aria-label="Unit" placeholder="Unit" value={scale.unit} onChange={(e) => setScale({ ...scale, unit: e.target.value })} />
                        <Button size="sm" onClick={applyScale}>Apply scale</Button>
                      </div>
                    )}
                    <MapEditor key={map.id} map={map} before={readMap(p.original, map)} now={readMap(p.data, map)} onEdit={(edits) => setP(change(p, editMap(p.data, map, edits)))} />
                  </div>
                )}
              </div>
            )}
          </Card>

          {changes.length > 0 && (
            <Card>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>Changes</h2>
                <Button onClick={() => save(`${base}-report.txt`, [report(p, p.simulated ? ['Practice file: do not write to a car.'] : [])], 'text/plain')} icon={<FileText size={16} />}>Save report</Button>
              </div>
              <div className="scroll-x"><table className="tbl">
                <thead><tr><th>Map</th><th>Purpose</th><th>Cells</th><th>Largest change</th></tr></thead>
                <tbody>{changes.map((c) => {
                  const d = Math.abs(c.minDelta) > Math.abs(c.maxDelta) ? c.minDelta : c.maxDelta;
                  const pct = Math.abs(c.minPct) > Math.abs(c.maxPct) ? c.minPct : c.maxPct;
                  return <tr key={c.map.id}><td>{c.map.title}</td><td>{ROLE_LABELS[c.map.role]}</td><td>{c.cells}</td><td className="mono">{d > 0 ? '+' : ''}{Number(d.toFixed(3))} {c.map.unit} ({pct > 0 ? '+' : ''}{pct.toFixed(1)} %)</td></tr>;
                })}</tbody>
              </table></div>
              {!checksum && <div style={{ marginTop: 12 }}><Notice kind="warn"><strong>The checksum is not corrected.</strong> An engine computer with a wrong checksum may not start. Let the flashing tool correct it before writing.</Notice></div>}
              <p className="muted" style={{ marginTop: 12 }}>Before writing: keep the original, use a stable battery supply, and check the result on a dynamometer with knock, exhaust temperature and mixture monitoring.</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
