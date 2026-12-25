import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, Info, OctagonAlert, Plus, Route, Trash2, TriangleAlert } from 'lucide-react';
import { useDiagnostics } from '../state/DiagnosticContext';
import { readJson, writeJson } from '../state/storage';
import { assessMileage, type MileageData, type MileageFinding, type ServiceRecord } from '../obd/odometer';
import { Button, Card, Notice, Spinner } from '../components/ui';

const KEY = 'autoscan.mileage.v1';
const ICON = { alert: OctagonAlert, check: TriangleAlert, ok: CircleCheck, info: Info } as const;
const LABEL: Record<MileageFinding['level'], string> = { alert: 'Contradiction', check: 'Investigate', ok: 'Matches', info: 'Note' };
const COLOR: Record<MileageFinding['level'], string> = { alert: 'var(--sev-critical)', check: 'var(--sev-medium)', ok: 'var(--sev-low)', info: 'var(--muted)' };
const MILE = 1.609344;

export function MileagePage() {
  const dx = useDiagnostics();
  const car = dx.info?.vin ?? 'manual';
  const [all, setAll] = useState<Record<string, ServiceRecord[]>>(() => readJson(KEY, {}));
  const [dash, setDash] = useState('');
  const [miles, setMiles] = useState(false);
  const [date, setDate] = useState('');
  const [km, setKm] = useState('');
  const [result, setResult] = useState<{ car: string; data: MileageData } | null>(null);
  const records = all[car] ?? [];
  const connected = dx.status === 'connected';
  const data = connected && result?.car === car ? result.data : null;
  const toKm = (t: string) => { const n = parseFloat(t.replace(/[,\s]/g, '')); return n > 0 ? n * (miles ? MILE : 1) : undefined; };
  const show = (v: number) => `${Math.round(miles ? v / MILE : v).toLocaleString('en-US')} ${miles ? 'mi' : 'km'}`;
  const dashKm = toKm(dash);
  const findings = assessMileage(dashKm, data, records);
  const setRecords = (list: ServiceRecord[]) => {
    const next = { ...all, [car]: list };
    setAll(next);
    writeJson(KEY, next);
  };
  const add = () => {
    const v = toKm(km);
    if (!date || v === undefined) return;
    setRecords([...records, { date, km: Math.round(v) }].sort((a, b) => a.date.localeCompare(b.date)));
    setKm('');
  };
  const read = async () => {
    const d = await dx.request('Could not read the mileage', (s) => s.readMileage(dx.vehicle.make));
    if (d) setResult({ car, data: d });
  };
  const worst = findings.some((f) => f.level === 'alert') ? 'alert' : findings.some((f) => f.level === 'check') ? 'check' : null;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Mileage check</h1>
          <p>Compares the dashboard with the mileage stored in the control units and with service records to find signs of tampering. Read only.</p>
        </div>
      </div>
      <div className="grid cols-2">
        <Card>
          <h2>1. Dashboard and records</h2>
          <div className="vib-form">
            <div className="field">
              <label htmlFor="m-dash">Shown on the dashboard</label>
              <input id="m-dash" className="input mono" inputMode="numeric" value={dash} onChange={(e) => setDash(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-unit">Unit</label>
              <select id="m-unit" className="select" value={miles ? 'mi' : 'km'} onChange={(e) => setMiles(e.target.value === 'mi')}><option value="km">km</option><option value="mi">miles</option></select>
            </div>
            <div className="field">
              <label htmlFor="m-date">Service or inspection date</label>
              <input id="m-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-km">Mileage on that date</label>
              <div className="row nowrap">
                <input id="m-km" className="input mono" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
                <Button onClick={add} disabled={!date || toKm(km) === undefined} icon={<Plus size={16} />}>Add</Button>
              </div>
            </div>
          </div>
          {records.length > 0 && (
            <table className="tbl" style={{ marginTop: 12 }}>
              <thead><tr><th>Date</th><th>Mileage</th><th><span className="sr-only">Remove</span></th></tr></thead>
              <tbody>{records.map((r, i) => (
                <tr key={`${r.date}-${i}`}><td>{r.date}</td><td className="mono">{show(r.km)}</td><td><button type="button" className="btn ghost sm icon-btn" aria-label={`Remove record of ${r.date}`} onClick={() => setRecords(records.filter((_, n) => n !== i))}><Trash2 size={16} /></button></td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
        <Card>
          <h2>2. Stored in the car</h2>
          {!connected ? <p className="muted">Connect an adapter to read the control units. <Link to="/connect">Connect</Link></p> : (
            <>
              <Button variant="primary" disabled={dx.busy !== null} onClick={() => void read()} icon={dx.busy === 'request' ? <Spinner size={16} /> : <Route size={16} />}>Read stored mileage</Button>
              {data && (
                <dl className="kv" style={{ marginTop: 16 }}>
                  {data.readings.map((r) => (
                    <div key={r.source} className="contents">
                      <dt>{r.source}</dt>
                      <dd><strong>{show(r.km)}</strong>{r.basis === 'community' && <span className="muted"> (unofficial identifier, raw {r.raw})</span>}</dd>
                    </div>
                  ))}
                  {data.sinceClear !== undefined && <><dt>Since codes were cleared</dt><dd>{show(data.sinceClear)}</dd></>}
                  {data.withMil !== undefined && <><dt>With warning light on</dt><dd>{show(data.withMil)}</dd></>}
                  {data.engineHours !== undefined && <><dt>Engine hours</dt><dd>{Math.round(data.engineHours)} h</dd></>}
                  <dt>VIN in modules</dt><dd>{data.vins.length ? `${data.vins.length} read, ${data.vins.filter((v) => v.vin !== data.obdVin).length} different` : 'None reported'}</dd>
                </dl>
              )}
              {data && data.readings.length === 0 && <div style={{ marginTop: 12 }}><Notice>This car does not report its mileage over OBD. Only the indirect clues and your records are compared.</Notice></div>}
            </>
          )}
        </Card>
      </div>
      <Card aria-live="polite">
        <h2>{worst === 'alert' ? 'The mileage contradicts itself' : worst === 'check' ? 'Something needs an explanation' : findings.length ? 'No contradiction found' : 'Result'}</h2>
        {findings.length === 0 ? <p className="muted">Enter the dashboard mileage, then read the car or add service records.</p> : (
          <ul className="checklist">
            {findings.map((f) => {
              const Icon = ICON[f.level];
              return <li key={f.text}><Icon size={20} aria-hidden color={COLOR[f.level]} style={{ flex: 'none' }} /><span><strong>{LABEL[f.level]}.</strong> {f.text}</span></li>;
            })}
          </ul>
        )}
        <p className="muted" style={{ marginTop: 12 }}>This is a hint, not proof. Professional tampering can change every control unit, and a replaced cluster is a legal reason for a difference. Compare with inspection reports and the wear of pedals, wheel and seat.</p>
      </Card>
    </div>
  );
}
