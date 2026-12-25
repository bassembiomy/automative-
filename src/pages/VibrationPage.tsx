import { useId, useMemo, useRef, useState } from 'react';
import { AudioLines, Car, ChevronDown, FileAudio, FlaskConical, Upload } from 'lucide-react';
import { useDiagnostics } from '../state/DiagnosticContext';
import { Button, Card, EmptyState, Notice, SeverityPill, Spinner } from '../components/ui';
import { SpectrumChart, type SpectrumMarker } from '../components/SpectrumChart';
import { analyze, aWeighting, isMoving, orderLabel, tyreCircumference, type Analysis, type Conditions, type Finding, type Situation } from '../vibration/analyze';
import { CHART, type Rates } from '../vibration/chart';
import { decodeFile, type Recording } from '../vibration/decode';
import { synthesize, type SynthKind } from '../vibration/synth';

interface Form {
  situation: Situation;
  fuel: Conditions['fuel'];
  cylinders: string;
  rpm: string;
  speed: string;
  tyre: string;
  drivetrain: Conditions['drivetrain'];
  finalDrive: string;
}

const START: Form = { situation: 'idle', fuel: 'petrol', cylinders: '4', rpm: '', speed: '', tyre: '205/55 R16', drivetrain: 'fwd', finalDrive: '4.1' };

const SITUATIONS: { value: Situation; label: string }[] = [
  { value: 'idle', label: 'Idling, standing still' },
  { value: 'revving', label: 'Revving, standing still' },
  { value: 'accelerating', label: 'Driving, accelerating' },
  { value: 'cruising', label: 'Driving, constant speed' },
  { value: 'coasting', label: 'Driving, coasting' },
  { value: 'braking', label: 'Braking' },
  { value: 'turning', label: 'Slow, tight turn' },
];

const SAMPLES: { kind: SynthKind; label: string; form: Partial<Form> }[] = [
  { kind: 'healthy', label: 'Healthy idle', form: { rpm: '800' } },
  { kind: 'misfire', label: 'Misfire', form: { rpm: '800' } },
  { kind: 'rod-knock', label: 'Rod knock', form: { rpm: '800' } },
  { kind: 'belt-squeal', label: 'Belt squeal', form: { rpm: '800' } },
  { kind: 'wheel-imbalance', label: 'Wheel imbalance', form: { situation: 'cruising', rpm: '2350', speed: '100' } },
  { kind: 'wheel-bearing', label: 'Wheel bearing', form: { situation: 'cruising', rpm: '2350', speed: '100' } },
];

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
const hz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${f.toFixed(1)} Hz`);

/** Check the form and convert it; returns the text of the first problem instead of guessing. */
function toConditions(f: Form): Conditions | string {
  const rpm = f.fuel === 'electric' ? undefined : num(f.rpm);
  const speedKmh = isMoving(f.situation) ? num(f.speed) : undefined;
  const circumference = tyreCircumference(f.tyre);
  const finalDrive = Number(f.finalDrive);
  if (rpm !== undefined && !(rpm >= 300 && rpm <= 9000)) return 'Engine speed must be between 300 and 9000 rpm.';
  if (speedKmh !== undefined && !(speedKmh >= 5 && speedKmh <= 250)) return 'Road speed must be between 5 and 250 km/h.';
  if (isMoving(f.situation) && !circumference) return 'Enter the tyre size as printed on the tyre, for example 205/55 R16.';
  if (isMoving(f.situation) && f.drivetrain !== 'fwd' && !(finalDrive >= 2 && finalDrive <= 7)) return 'The final drive ratio must be between 2 and 7.';
  return { situation: f.situation, fuel: f.fuel, cylinders: Number(f.cylinders), rpm, speedKmh, tyreCircumference: circumference ?? 1.93, drivetrain: f.drivetrain, finalDrive: finalDrive || 4.1 };
}

/** Speeds that follow from the form alone, used for the chart before a recording is analysed. */
function enteredRates(c: Conditions | string): Rates {
  if (typeof c === 'string') return {};
  const crank = c.rpm ? c.rpm / 60 : undefined;
  const wheel = c.speedKmh ? c.speedKmh / 3.6 / c.tyreCircumference : undefined;
  return { crank, firingOrder: crank ? c.cylinders / 2 : undefined, wheel, prop: wheel && c.drivetrain !== 'fwd' ? wheel * c.finalDrive : undefined };
}

function markersFor(r: Rates): SpectrumMarker[] {
  const out: SpectrumMarker[] = [];
  if (r.crank && r.firingOrder) {
    out.push({ freq: r.crank / 2, label: '0.5x crank' });
    if (r.firingOrder !== 1) out.push({ freq: r.crank, label: '1x crank' });
    out.push({ freq: r.crank * r.firingOrder, label: 'Firing' });
  }
  if (r.wheel) out.push({ freq: r.wheel, label: '1x wheel' }, { freq: 2 * r.wheel, label: '2x wheel' });
  if (r.prop) out.push({ freq: r.prop, label: 'Propshaft' });
  return out;
}

function FindingCard({ finding, rank, defaultOpen }: { finding: Finding; rank: number; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const { fault, match, evidence } = finding;
  return (
    <article className={`code-card ${fault.severity} ${open ? 'open' : ''}`}>
      <button type="button" className="code-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span className="code-id">{rank}</span>
        <span className="code-main">
          <span className="code-title">{fault.title}</span>
          <span className="code-meta">
            <span className="badge">{fault.group}</span>
            <SeverityPill severity={fault.severity} />
            <span className={`badge ${match === 'strong' ? 'accent' : ''}`}>{match === 'strong' ? 'Strong match' : match === 'possible' ? 'Possible match' : 'Weak hint'}</span>
          </span>
        </span>
        <ChevronDown className="chev" size={20} aria-hidden />
      </button>
      {open && (
        <div id={id} className="code-body">
          <div style={{ paddingTop: 12 }}>
            <h4>What the recording shows</h4>
            <ul>{evidence.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
          <div className="two">
            <div>
              <h4>Likely causes</h4>
              <ul>{fault.causes.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
            <div>
              <h4>Check in this order</h4>
              <ol className="steps">{fault.checks.map((s) => <li key={s}>{s}</li>)}</ol>
            </div>
          </div>
          <div>
            <h4>Fix</h4>
            <p>{fault.fix}</p>
          </div>
          <div className={`drive-box ${fault.severity}`}>
            <Car size={18} aria-hidden style={{ flex: 'none', marginTop: 2 }} />
            <div><strong>Can I drive?</strong> {fault.canDrive}</div>
          </div>
        </div>
      )}
    </article>
  );
}

function Results({ result, name }: { result: Analysis; name: string }) {
  const [view, setView] = useState<'low' | 'high'>('low');
  const [weighted, setWeighted] = useState(false);
  const { rates, findings } = result;
  const clear = findings.filter((f) => f.match !== 'weak');
  const points = useMemo(() => {
    if (!weighted) return result[view];
    const w = result[view].map((p) => ({ freq: p.freq, db: p.db + aWeighting(p.freq) }));
    const top = Math.max(...w.map((p) => p.db));
    return w.map((p) => ({ freq: p.freq, db: Math.max(-80, p.db - top) }));
  }, [result, view, weighted]);
  const fMax = view === 'low' ? 250 : Math.ceil(result.high[result.high.length - 1].freq / 1000) * 1000;

  return (
    <>
      {result.warnings.length > 0 && (
        <Notice kind="warn">
          <strong>Limits of this recording</strong>
          <ul className="steps">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}
      <section className="stack" aria-label="Diagnosis">
        <h2>{clear.length ? 'Where the fault may come from' : 'No clear fault pattern found'}</h2>
        {clear.length === 0 && (
          <p className="muted">Nothing in {name} clearly matches a known fault signature. This does not prove the car is healthy: record again closer to the noise and in the situation where you notice it.</p>
        )}
        {findings.map((f, i) => <FindingCard key={f.fault.id} finding={f} rank={i + 1} defaultOpen={i === 0 && f.match !== 'weak'} />)}
        {findings.length > 0 && <p className="muted">The match describes how well the sound fits the signature. It is not a probability: confirm with the listed checks before replacing parts.</p>}
      </section>
      <Card>
        <h2>Amplitude spectrum</h2>
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="chips" role="group" aria-label="Frequency range">
            <button type="button" className="chip" aria-pressed={view === 'low'} onClick={() => setView('low')}>Rotation, 0-250 Hz</button>
            <button type="button" className="chip" aria-pressed={view === 'high'} onClick={() => setView('high')}>Noise, 0-{Math.round(fMaxHigh(result))} kHz</button>
          </div>
          <button type="button" className="chip" aria-pressed={weighted} onClick={() => setWeighted((v) => !v)}>A-weighting</button>
        </div>
        <SpectrumChart
          points={points} fMax={fMax} markers={view === 'low' ? markersFor(rates) : []}
          title={`Amplitude spectrum of ${name}${weighted ? ', A-weighted' : ''}, in dB relative to the strongest peak`}
          nameOf={view === 'low' ? (f) => orderLabel(f, rates, 0.5) : undefined}
        />
        <p className="muted" style={{ marginTop: 8 }}>Amplitude in dB below the strongest peak.{weighted ? ' A-weighting shows what the ear hears; low-frequency vibration looks smaller than it is.' : ''}</p>
      </Card>
      <div className="grid cols-2">
        <Card>
          <h2>Key readings</h2>
          <dl className="kv">
            <dt>Recording</dt><dd>{name}, {result.seconds.toFixed(1)} s</dd>
            <dt>Engine speed</dt><dd>{result.rpm ? `${Math.round(result.rpm)} rpm (${result.rpmSource === 'estimated' ? 'estimated from the sound' : 'from your entry'})` : 'Unknown'}</dd>
            {rates.crank && rates.firingOrder && <><dt>Firing</dt><dd>{hz(rates.crank * rates.firingOrder)}</dd></>}
            {rates.wheel && <><dt>Wheel speed</dt><dd>{hz(rates.wheel)}</dd></>}
            {rates.prop && <><dt>Propshaft</dt><dd>{hz(rates.prop)}</dd></>}
            <dt>Level</dt><dd>{result.levelDb.toFixed(1)} dBFS, A-weighted {result.levelDbA.toFixed(1)} dBFS (not calibrated)</dd>
            <dt>Crest factor</dt><dd>{result.crest.toFixed(1)} (peak / average; knocks raise it)</dd>
          </dl>
        </Card>
        <Card>
          <h2>Strongest peaks below 250 Hz</h2>
          {result.peaks.length === 0 ? <p className="muted">No distinct peaks.</p> : (
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>Frequency</th><th>Amplitude</th><th>Belongs to</th></tr></thead>
                <tbody>
                  {result.peaks.map((p) => (
                    <tr key={p.freq}><td className="mono">{hz(p.freq)}</td><td className="mono">{p.db.toFixed(1)} dB</td><td>{p.label ?? 'Not a known order'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

const fMaxHigh = (r: Analysis) => Math.ceil(r.high[r.high.length - 1].freq / 1000);

export function VibrationPage() {
  const { live, scan } = useDiagnostics();
  const liveRpm = live.values[0x0c];
  const liveSpeed = live.values[0x0d];
  const [form, setForm] = useState<Form>(START);
  const [useCodes, setUseCodes] = useState(true);
  const [rec, setRec] = useState<Recording | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ data: Analysis; key: string; id: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const job = useRef(0);

  const codes = useMemo(() => [...new Set([...(scan?.stored ?? []), ...(scan?.pending ?? [])].map((c) => c.code))], [scan]);
  const moving = isMoving(form.situation);
  const conditions = toConditions(form);
  const rates = result?.data.rates ?? enteredRates(conditions);
  const matched = new Map(result?.data.findings.map((f) => [f.fault.id, f.match]));
  const keyOf = (f: Form, withCodes: boolean) => JSON.stringify([f, withCodes]);
  const stale = !!result && result.key !== keyOf(form, useCodes);
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));

  /** Load (when needed) and analyse. Only the latest request may show its result. */
  const run = async (load: () => Recording | Promise<Recording>, f: Form) => {
    const id = ++job.current;
    setError(null);
    setResult(null);
    const c = toConditions(f);
    setBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 30)); // let the spinner paint before the calculation blocks
      const r = await load();
      if (id !== job.current) return;
      setRec(r);
      if (typeof c === 'string') throw new Error(c);
      const data = analyze(r.samples, r.rate, c, useCodes && !r.simulated ? codes : []);
      setResult({ data, key: keyOf(f, useCodes), id });
    } catch (e) {
      if (id === job.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === job.current) setBusy(false);
    }
  };

  const onFile = (file?: File) => {
    if (!file) return;
    setRec(null);
    void run(() => decodeFile(file), form);
  };

  const onSample = (s: (typeof SAMPLES)[number]) => {
    const f = { ...START, ...s.form };
    setForm(f);
    void run(() => {
      const c = toConditions(f);
      if (typeof c === 'string') throw new Error(c);
      return { name: `${s.label} (simulated)`, samples: synthesize(s.kind, c, 44100, 10), rate: 44100, simulated: true };
    }, f);
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Sound &amp; vibration</h1>
          <p>Upload a recording of the car. The amplitude spectrum is compared with rotation speeds to show where a fault may come from. The file stays on this device.</p>
        </div>
      </div>

      <div className="grid cols-2">
        <Card>
          <h2>1. How was it recorded?</h2>
          <div className="vib-form">
            <div className="field wide">
              <label htmlFor="v-sit">Situation</label>
              <select id="v-sit" className="select" value={form.situation} onChange={(e) => set({ situation: e.target.value as Situation })}>
                {SITUATIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="v-fuel">Engine</label>
              <select id="v-fuel" className="select" value={form.fuel} onChange={(e) => set({ fuel: e.target.value as Form['fuel'] })}>
                <option value="petrol">Petrol / hybrid</option>
                <option value="diesel">Diesel</option>
                <option value="electric">Electric</option>
              </select>
            </div>
            {form.fuel !== 'electric' && (
              <>
                <div className="field">
                  <label htmlFor="v-cyl">Cylinders</label>
                  <select id="v-cyl" className="select" value={form.cylinders} onChange={(e) => set({ cylinders: e.target.value })}>
                    {['2', '3', '4', '5', '6', '8', '10', '12'].map((n) => <option key={n}>{n}</option>)}
                  </select>
                </div>
                <div className="field wide">
                  <label htmlFor="v-rpm">Engine speed (rpm)</label>
                  <div className="row nowrap">
                    <input id="v-rpm" className="input mono" type="number" inputMode="numeric" value={form.rpm} placeholder={form.situation === 'idle' ? 'Estimated when empty' : 'From the rev counter'} onChange={(e) => set({ rpm: e.target.value })} />
                    {liveRpm > 0 && <Button size="sm" onClick={() => set({ rpm: String(Math.round(liveRpm)) })}>Use live {Math.round(liveRpm)}</Button>}
                  </div>
                </div>
              </>
            )}
            {moving && (
              <>
                <div className="field wide">
                  <label htmlFor="v-speed">Road speed (km/h)</label>
                  <div className="row nowrap">
                    <input id="v-speed" className="input mono" type="number" inputMode="numeric" value={form.speed} onChange={(e) => set({ speed: e.target.value })} />
                    {liveSpeed > 0 && <Button size="sm" onClick={() => set({ speed: String(Math.round(liveSpeed)) })}>Use live {Math.round(liveSpeed)}</Button>}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="v-tyre">Tyre size</label>
                  <input id="v-tyre" className="input mono" value={form.tyre} onChange={(e) => set({ tyre: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="v-drive">Driven wheels</label>
                  <select id="v-drive" className="select" value={form.drivetrain} onChange={(e) => set({ drivetrain: e.target.value as Form['drivetrain'] })}>
                    <option value="fwd">Front</option>
                    <option value="rwd">Rear</option>
                    <option value="awd">All</option>
                  </select>
                </div>
                {form.drivetrain !== 'fwd' && (
                  <div className="field wide">
                    <label htmlFor="v-fd">Final drive ratio</label>
                    <input id="v-fd" className="input mono" type="number" step="0.01" value={form.finalDrive} onChange={(e) => set({ finalDrive: e.target.value })} />
                  </div>
                )}
              </>
            )}
            {codes.length > 0 && (
              <label className="check wide">
                <input type="checkbox" checked={useCodes} onChange={(e) => setUseCodes(e.target.checked)} />
                <span>The recording is from the scanned car: consider its trouble codes ({codes.slice(0, 4).join(', ')}{codes.length > 4 ? '…' : ''})</span>
              </label>
            )}
          </div>
        </Card>

        <Card>
          <h2>2. Upload the recording</h2>
          <div className="stack">
            <input ref={fileRef} type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.opus,.flac,.webm,.mp4" className="sr-only" tabIndex={-1} aria-label="Audio file" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="row">
              <Button variant="primary" icon={<Upload size={16} />} disabled={busy} onClick={() => fileRef.current?.click()}>Upload recording</Button>
              {rec && !busy && (stale || !result) && <Button onClick={() => void run(() => rec, form)}>Analyse again</Button>}
              {busy && <Spinner label="Analysing" />}
            </div>
            {rec && <p className="row nowrap"><FileAudio size={16} aria-hidden /> <span style={{ overflowWrap: 'anywhere' }}>{rec.name}</span></p>}
            <ul className="tips">
              <li>Record 10-30 seconds with steady engine or road speed.</li>
              <li>Hold the phone close to the noise, away from wind. Laying it on the seat rail or body picks up more vibration.</li>
              <li>Use a voice recorder set to high quality. Calls and chat voice messages remove much of the car sound.</li>
              <li>While driving, let a passenger record.</li>
            </ul>
            <div>
              <h3>Or try a simulated sound</h3>
              <div className="chips">
                {SAMPLES.map((s) => (
                  <button key={s.kind} type="button" className="chip" disabled={busy} onClick={() => onSample(s)}><FlaskConical size={14} aria-hidden /> {s.label}</button>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {error && <Notice kind="err">{error}</Notice>}
      {stale && <Notice kind="warn">The details above changed. Press &quot;Analyse again&quot; to update the result.</Notice>}
      {rec?.simulated && result && <Notice>This is a computer-generated example, not a recording of a real car.</Notice>}
      {result && rec ? <Results key={result.id} result={result.data} name={rec.name} /> : !busy && !error && (
        <EmptyState icon={<AudioLines size={28} />} title="No recording yet">Fill in how the sound was recorded, then upload it.</EmptyState>
      )}

      <Card>
        <h2>Troubleshooting chart</h2>
        <p className="muted" style={{ marginBottom: 12 }}>
          {rates.crank || rates.wheel ? 'Expected frequencies are calculated for the speeds of this recording.' : 'Enter engine or road speed to see the expected frequencies for your car.'}
        </p>
        <div className="scroll-x">
          <table className="tbl vib-chart">
            <thead><tr><th>Fault</th><th>Pattern in the spectrum</th><th>Expected at</th><th>First check</th></tr></thead>
            <tbody>
              {CHART.map((r) => {
                const f = r.expected(rates);
                const m = matched.get(r.id);
                return (
                  <tr key={r.id} className={m && m !== 'weak' ? 'hit' : undefined}>
                    <th scope="row">
                      {r.title}
                      <span className="code-meta"><span className="badge">{r.group}</span>{m && <span className={`badge ${m === 'weak' ? '' : 'accent'}`}>{m === 'weak' ? 'Weak hint' : 'Matches'}</span>}</span>
                    </th>
                    <td>{r.signature}</td>
                    <td className="mono">{f.length ? f.map(hz).join(r.id === 'tyre-hum' ? ' to ' : ', ') : '-'}</td>
                    <td>{r.checks[0]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
