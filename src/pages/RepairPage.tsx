import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, OctagonAlert, Plug, RefreshCw, Trash2, Wrench } from 'lucide-react';
import { useDiagnostics } from '../state/DiagnosticContext';
import { readJson, writeJson } from '../state/storage';
import { findCauses } from '../diagnosis/rules';
import { lookup } from '../data/dtc';
import { Button, Card, EmptyState, Notice, Spinner } from '../components/ui';
import { ClearCodesDialog } from '../components/ClearCodesDialog';

interface Job {
  /** VIN or make of the car the notes belong to */
  car: string;
  /** codes before the repair */
  before: string[];
  clearedAt?: number;
  /** ticked checks as "cause:index" */
  done: string[];
}

const timestamp = () => Date.now();
const KEY = 'autoscan.repair.v1';

export function RepairPage() {
  const dx = useDiagnostics();
  const car = dx.info?.vin ?? dx.vehicle.make ?? 'car';
  const [stored, setStored] = useState<Job>(() => readJson<Job>(KEY, { car: '', before: [], done: [] }));
  const [confirm, setConfirm] = useState(false);
  const [ready, setReady] = useState<{ supported: number; open: number } | null>(null);
  const job: Job = stored.car === car ? stored : { car, before: [], done: [] };
  const save = (p: Partial<Job>) => {
    const next = { ...job, ...p };
    setStored(next);
    writeJson(KEY, next);
  };

  if (dx.status !== 'connected' || !dx.scan) {
    return (
      <div className="stack">
        <div className="page-head"><h1>Repair assistant</h1></div>
        <EmptyState icon={<Wrench size={28} />} title="Not connected" action={<Link className="btn primary" to="/connect"><Plug size={16} aria-hidden /> Connect an adapter</Link>}>
          Connect to the car. The assistant groups its codes into root causes, shows what to check first, and verifies the repair.
        </EmptyState>
      </div>
    );
  }

  const { scan, busy } = dx;
  const codes = [...new Set([...scan.stored, ...scan.pending, ...(dx.modules ?? []).flatMap((m) => m.dtcs)].map((d) => d.code))];
  const freeze = Object.fromEntries((scan.freezeFrame?.values ?? []).map((v) => [v.pid, v.value]));
  const battery = parseFloat(dx.voltage ?? '');
  const causes = findCauses({ codes, freeze, live: dx.live.values, battery: Number.isFinite(battery) ? battery : undefined, make: dx.vehicle.make });
  const back = job.before.filter((c) => codes.includes(c));

  const clear = async () => {
    const before = codes;
    if (await dx.clearCodes()) {
      save({ before, clearedAt: timestamp() });
      setReady(null);
      setConfirm(false);
    }
  };
  const verify = async () => {
    await dx.refreshCodes();
    setReady((await dx.request('Could not read the self-tests', (s) => s.readReadiness())) ?? null);
  };
  const toggle = (id: string) => save({ done: job.done.includes(id) ? job.done.filter((d) => d !== id) : [...job.done, id] });

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Repair assistant</h1>
          <p>Probable root causes of the stored codes, in the order to repair them. Confirm each one with its checks before buying parts.</p>
        </div>
        <Button onClick={() => void dx.refreshCodes()} disabled={busy !== null} icon={busy === 'codes' ? <Spinner size={16} /> : <RefreshCw size={16} />}>Read codes</Button>
      </div>

      {job.clearedAt && (
        <Card>
          <h2>Repair check</h2>
          <p className="muted" style={{ marginBottom: 12 }}>Codes were cleared on {new Date(job.clearedAt).toLocaleString()}. Drive normally, then test again.</p>
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>Code before</th><th>Meaning</th><th>Now</th></tr></thead>
              <tbody>
                {job.before.map((c) => (
                  <tr key={c}><td className="mono">{c}</td><td>{lookup(c, dx.vehicle.make).title}</td><td>{codes.includes(c) ? <strong>Came back</strong> : 'Not stored'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {ready && (
            <div style={{ marginTop: 12 }}>
              {back.length > 0 ? <Notice kind="err">{back.join(', ')} came back: this fault is not repaired.</Notice>
                : ready.open > 0 ? <Notice kind="warn">No code came back so far, but {ready.open} of {ready.supported} self-tests have not run yet. The repair is not confirmed. Drive in town and on the motorway, then test again.</Notice>
                : <Notice kind="ok">All {ready.supported} self-tests are finished and no code came back: the repair of the engine faults is confirmed.</Notice>}
            </div>
          )}
          <div className="actions" style={{ marginTop: 12 }}>
            <Button variant="primary" disabled={busy !== null} onClick={() => void verify()} icon={busy ? <Spinner size={16} /> : <CircleCheck size={16} />}>Test the repair</Button>
            <Button onClick={() => save({ before: [], clearedAt: undefined, done: [] })}>Finish</Button>
          </div>
        </Card>
      )}

      {causes.length === 0 ? (
        <EmptyState icon={<CircleCheck size={28} />} title="No faults to repair">
          The engine control unit reports no codes. Run a <Link to="/modules">module scan</Link> to include ABS, airbag and body faults.
        </EmptyState>
      ) : (
        <>
          {!dx.modules && dx.info?.protocol.can && <Notice>Only engine codes are included. Run a <Link to="/modules">module scan</Link> to add ABS, airbag and body faults.</Notice>}
          <ol className="stack plain">
            {causes.map((c, i) => (
              <li key={c.id}>
                <Card>
                  <h2>{i + 1}. {c.title}</h2>
                  <div className="code-meta" style={{ margin: '8px 0 12px' }}>
                    {c.explains.map((code) => <span key={code} className="badge mono">{code}</span>)}
                    {c.consequence && <span className="badge accent">Probably a consequence, repair the others first</span>}
                  </div>
                  {c.stop && <div style={{ marginBottom: 12 }}><Notice kind="err"><strong>Do not drive.</strong> Repair this before using the car again.</Notice></div>}
                  {c.evidence.length > 0 && <ul className="steps muted" style={{ marginBottom: 12 }}>{c.evidence.map((e) => <li key={e}>{e}</li>)}</ul>}
                  <h3>Check in this order</h3>
                  <div className="steps-check">
                    {c.checks.map((t, n) => (
                      <label key={t} className="check">
                        <input type="checkbox" checked={job.done.includes(`${c.id}:${n}`)} onChange={() => toggle(`${c.id}:${n}`)} />
                        <span>{t}</span>
                      </label>
                    ))}
                  </div>
                  <h3 style={{ marginTop: 12 }}>Repair</h3>
                  <p>{c.fix}</p>
                </Card>
              </li>
            ))}
          </ol>
          <Card>
            <h2 className="row" style={{ gap: 8 }}><OctagonAlert size={18} aria-hidden /> After the repair</h2>
            <p className="muted" style={{ marginBottom: 12 }}>Clearing removes the stored codes, not the fault. A code whose cause is still there comes back.</p>
            <Button variant="danger" disabled={busy !== null} onClick={() => setConfirm(true)} icon={<Trash2 size={16} />}>Clear engine codes and check the repair</Button>
          </Card>
        </>
      )}
      <ClearCodesDialog open={confirm} busy={busy === 'clear'} onCancel={() => setConfirm(false)} onConfirm={() => void clear()} />
    </div>
  );
}
