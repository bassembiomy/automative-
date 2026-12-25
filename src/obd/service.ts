import { Elm327, ElmError, type LogFn } from './elm327';
import type { Transport } from './transport/Transport';
import { parseDtcResponses, parseMonitorStatus } from './dtc';
import { decodePid, parseSupportedPids, pidHex, PID_MAP } from './pids';
import { parseVinResponses } from './vin';
import { FREEZE_PIDS, parseFreezeValue, type FreezeFrame } from './freezeFrame';
import { candidateModules, type ModuleDef } from './modules';
import {
  KWP_CLEAR_DTC_REQUEST, nrcText, KWP_READ_DTC_REQUEST, parseKwpReadDtc, parseUdsClear, parseUdsReadDtc as parseUdsRead, UDS_CLEAR_DTC_REQUEST, UDS_READ_DTC_REQUEST,
} from './uds';
import type { ConnectionInfo, ConnectStepId, DtcRecord, ModuleResult, ScanResult, StepState } from './types';
import { functionalHeader, isCanProtocol, protocolFromDpn } from './protocols';
import { toHex, type EcuResponse } from './parser';
import { ODOMETER_SOURCES, type MileageData } from './odometer';

export type ProgressFn = (id: ConnectStepId, state: StepState, detail?: string) => void;

export interface ServiceOptions {
  onLog?: LogFn;
  resetDelayMs?: number;
  timeoutMs?: number;
  /** ELM protocol number 1-9 to force, or '0' / undefined for automatic detection. */
  protocol?: string;
}

/** High level diagnostic operations built on the ELM327 driver. */
export class DiagnosticService {
  readonly elm: Elm327;
  info: ConnectionInfo | null = null;
  /** While true (module scan / clear changes the CAN header), live polling is suspended. */
  paused = false;

  private readonly forcedProtocol: string;

  constructor(readonly transport: Transport, opts: ServiceOptions = {}) {
    this.forcedProtocol = opts.protocol ?? '0';
    this.elm = new Elm327(transport, { onLog: opts.onLog, resetDelayMs: opts.resetDelayMs, defaultTimeoutMs: opts.timeoutMs });
  }

  get isCan(): boolean {
    return isCanProtocol(this.info?.protocol);
  }

  async connect(progress: ProgressFn = () => {}): Promise<ConnectionInfo> {
    progress('open', 'running');
    try {
      await this.transport.open();
      progress('open', 'ok');
    } catch (e) {
      progress('open', 'fail', e instanceof Error ? e.message : 'Could not open the port');
      throw e;
    }

    progress('reset', 'running');
    let banner: string;
    try {
      banner = await this.elm.resetAdapter();
      await this.elm.configure();
      progress('reset', 'ok', banner);
    } catch (e) {
      progress('reset', 'fail', e instanceof Error ? e.message : 'Adapter did not answer');
      await this.transport.close().catch(() => undefined);
      throw e;
    }

    progress('protocol', 'running', 'Searching for the vehicle protocol (can take 10 s)');
    let protocol;
    try {
      protocol = await this.elm.detectProtocol(this.forcedProtocol, (id) =>
        progress('protocol', 'running', `Automatic search failed, trying ${protocolFromDpn(id).name}`));
      progress('protocol', 'ok', protocol.name);
    } catch (e) {
      const msg = e instanceof ElmError && e.kind === 'UNABLE_TO_CONNECT'
        ? 'Unable to connect to the vehicle. Turn the ignition ON and check the adapter is plugged into the OBD port.'
        : e instanceof Error ? e.message : 'Protocol detection failed';
      progress('protocol', 'fail', msg);
      await this.transport.close().catch(() => undefined);
      throw e;
    }

    const voltage = await this.elm.readVoltage();
    const version = (await this.elm.readVersion()) ?? banner;
    const supportedPids = await this.readSupportedPids().catch(() => []); // optional: the car is already talking

    progress('vin', 'running');
    let vin: string | undefined;
    try {
      vin = await this.readVin();
      progress('vin', vin ? 'ok' : 'skipped', vin ?? 'Vehicle did not report a VIN');
    } catch {
      progress('vin', 'skipped', 'Vehicle did not report a VIN');
    }

    this.info = { adapter: version, voltage, protocol, supportedPids, vin, transport: this.transport.kind };
    return this.info;
  }

  async disconnect(): Promise<void> {
    this.info = null;
    await this.transport.close();
  }

  async readSupportedPids(): Promise<number[]> {
    const all: number[] = [];
    for (const base of [0x00, 0x20, 0x40, 0x60, 0x80, 0xa0]) {
      const res = await this.elm.requestOrEmpty(`01${pidHex(base)}`, 5000);
      // Several ECUs may answer (engine + transmission): merge them, whoever replies first.
      const maps = res.filter((x) => x.data[0] === 0x41 && x.data[1] === base);
      if (!maps.length) break;
      const pids = [...new Set(maps.flatMap((r) => parseSupportedPids(base, r.data.slice(2, 6))))].sort((a, b) => a - b);
      all.push(...pids);
      if (!pids.includes(base + 0x20)) break;
    }
    return all.filter((p) => p % 0x20 !== 0);
  }

  async readVin(): Promise<string | undefined> {
    const res = await this.elm.requestOrEmpty('0902', 8000);
    return parseVinResponses(res);
  }

  async readBattery(): Promise<string | undefined> {
    return this.elm.readVoltage();
  }

  async readStatus(): Promise<{ mil: boolean; count: number }> {
    const res = await this.elm.requestOrEmpty('0101');
    // Every emission-related ECU reports its own lamp state and count.
    const total = { mil: false, count: 0 };
    for (const r of res) {
      const s = parseMonitorStatus(r.data);
      if (!s) continue;
      total.mil ||= s.mil;
      total.count += s.count;
    }
    return total;
  }

  /** Self-tests of the emission system that are supported / not finished since the last clear (PID 01). */
  async readReadiness(): Promise<{ supported: number; open: number } | undefined> {
    const d = (await this.readPidBytes(0x01))?.data;
    if (!d || d.length < 4) return undefined;
    const bits = (n: number) => n.toString(2).replace(/0/g, '').length;
    const [, b, c, e] = d;
    return { supported: bits(b & 0x07) + bits(c), open: bits((b >> 4) & b & 0x07) + bits(e & c) };
  }

  private async readCodeList(hex: string, sid: 0x43 | 0x47 | 0x4a, kind: DtcRecord['kind']): Promise<DtcRecord[]> {
    try {
      const res = await this.elm.requestOrEmpty(hex, 6000);
      return parseDtcResponses(res, sid, { can: this.isCan }).map((d) => ({ ...d, kind }));
    } catch (e) {
      if (e instanceof ElmError && (e.kind === 'UNKNOWN_COMMAND' || e.kind === 'DATA_ERROR')) return [];
      throw e;
    }
  }

  async readAllCodes(): Promise<ScanResult> {
    const status = await this.readStatus();
    const stored = await this.readCodeList('03', 0x43, 'stored');
    const pending = await this.readCodeList('07', 0x47, 'pending');
    const permanent = await this.readCodeList('0A', 0x4a, 'permanent');
    let freezeFrame: FreezeFrame | undefined;
    if (stored.length > 0 || status.count > 0) {
      try {
        freezeFrame = await this.readFreezeFrame();
      } catch {
        freezeFrame = undefined;
      }
    }
    return { timestamp: Date.now(), stored, pending, permanent, mil: status.mil, reportedCount: status.count, freezeFrame };
  }

  async readFreezeFrame(): Promise<FreezeFrame | undefined> {
    const frame: FreezeFrame = { values: [] };
    const dtcRes = await this.elm.requestOrEmpty('020200');
    const first = dtcRes.find((r) => r.data[0] === 0x42 && r.data[1] === 0x02);
    if (!first) return undefined;
    const found = parseDtcResponses([{ ecu: first.ecu, data: [0x43, 0, ...first.data.slice(3, 5)] }], 0x43, { can: true });
    frame.dtc = found[0]?.code;
    for (const pid of FREEZE_PIDS) {
      if (this.info && this.info.supportedPids.length && !this.info.supportedPids.includes(pid)) continue;
      const res = await this.elm.requestOrEmpty(`02${pidHex(pid)}00`);
      const r = res.find((x) => x.data[0] === 0x42 && x.data[1] === pid);
      const val = r ? parseFreezeValue(r.data) : undefined;
      if (val) frame.values.push(val);
    }
    return frame.dtc || frame.values.length ? frame : undefined;
  }

  /** Mode 04. Throws if the ECU does not confirm. */
  async clearCodes(): Promise<void> {
    const res = await this.elm.request('04', 8000);
    if (!res.some((r) => r.data[0] === 0x44)) throw new Error('The vehicle did not confirm that codes were cleared.');
  }

  async readLive(pids: number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    for (const pid of pids) {
      if (this.paused) break;
      if (!PID_MAP.has(pid)) continue;
      const res = await this.elm.requestOrEmpty(`01${pidHex(pid)}`, 2500);
      const r = res.find((x) => x.data[0] === 0x41 && x.data[1] === pid);
      if (!r) continue;
      const v = decodePid(pid, r.data.slice(2));
      if (v !== undefined) out.set(pid, v);
    }
    return out;
  }

  // ---- UDS module scan (CAN only) --------------------------------------------------------

  private async selectModule(m: ModuleDef): Promise<void> {
    if (m.tx.length > 3) await this.elm.send(`ATCP ${m.tx.slice(0, 2)}`);
    await this.elm.send(`ATSH ${m.tx.slice(-6)}`);
    await this.elm.send(`ATCRA ${m.rx}`);
    if (m.target) {
      const ext = await this.elm.sendLenient(`ATCEA ${m.target}`);
      // Without this command the request would reach the wrong module or none.
      if (ext.error) throw new ElmError('UNKNOWN_COMMAND', 'This adapter does not support BMW module addressing (ATCEA).');
      this.extended = true;
    } else if (this.extended) {
      await this.elm.sendLenient('ATCEA');
      this.extended = false;
    }
    // Long replies need a flow-control frame addressed to this module. The adapter's default only fits
    // the 7E0-7E7 range, so without this VAG/Nissan/Renault modules with several codes stop after one frame.
    // Clones without these commands answer "?" and keep their default behaviour.
    const fc = await this.elm.sendLenient(`ATFCSH ${m.tx}`);
    if (fc.error) return;
    if ((await this.elm.sendLenient(`ATFCSD ${m.target ?? ''}300000`)).error) return;
    await this.elm.sendLenient('ATFCSM1');
  }

  /** Send a diagnostic request to the selected module, waiting longer when it answers "response pending". */
  private async moduleRequest(hex: string, sid: number, timeoutMs: number): Promise<EcuResponse | undefined> {
    const pick = (res: EcuResponse[]) =>
      res.find((r) => r.data[0] === sid + 0x40) ?? res.find((r) => r.data[0] === 0x7f && r.data[1] === sid && r.data[2] !== 0x78);
    const res = await this.elm.requestOrEmpty(hex, timeoutMs);
    const reply = pick(res);
    if (reply || !res.some((r) => r.data[0] === 0x7f && r.data[2] === 0x78)) return reply;
    await this.elm.sendLenient('ATST FF');
    try {
      return pick(await this.elm.requestOrEmpty(hex, timeoutMs + 5000));
    } finally {
      await this.elm.sendLenient('ATST 32'); // adapter default (about 200 ms)
    }
  }

  /** true while the adapter puts a BMW target byte in front of every request */
  private extended = false;

  private async restoreHeaders(): Promise<void> {
    // Each step on its own: an unsupported command must not leave the adapter addressing a single module.
    for (const cmd of [...(this.extended ? ['ATCEA'] : []), 'ATFCSM0', 'ATAR', `ATSH ${functionalHeader(this.info?.protocol)}`]) {
      await this.elm.sendLenient(cmd).catch(() => undefined);
    }
    this.extended = false;
  }

  async scanModules(make: string | undefined, onProgress?: (done: number, total: number, current: ModuleDef) => void): Promise<ModuleResult[]> {
    if (!this.isCan) throw new Error('Module scan needs a CAN (ISO 15765-4) connection.');
    const candidates = candidateModules(make, this.info?.protocol.extended);
    const results: ModuleResult[] = [];
    this.paused = true;
    try {
      for (let i = 0; i < candidates.length; i++) {
        const module = candidates[i];
        onProgress?.(i, candidates.length, module);
        try {
          await this.selectModule(module);
          const reply = await this.moduleRequest(UDS_READ_DTC_REQUEST, 0x19, 2500);
          if (!reply) {
            results.push({ module, status: 'no-response', dtcs: [] });
            continue;
          }
          let parsed = parseUdsRead(reply.data);
          if (!parsed.ok) {
            // The module is there but does not speak UDS: older cars use KWP2000 service 18 over CAN.
            const kwp = await this.moduleRequest(KWP_READ_DTC_REQUEST, 0x18, 2500);
            const old = kwp && parseKwpReadDtc(kwp.data);
            if (old?.ok) parsed = old;
          }
          if (parsed.ok) results.push({ module, status: 'ok', dtcs: parsed.dtcs });
          else results.push({ module, status: 'error', message: parsed.reason, dtcs: [] });
        } catch (e) {
          if (e instanceof ElmError && (e.kind === 'NO_DATA' || e.kind === 'TIMEOUT' || e.kind === 'CAN_ERROR' || e.kind === 'BUS_BUSY')) {
            results.push({ module, status: 'no-response', dtcs: [] });
          } else if (e instanceof ElmError && e.kind !== 'NOT_OPEN') {
            // A garbled reply from one module must not abort the scan of the others.
            results.push({ module, status: 'error', message: e.kind.replace(/_/g, ' ').toLowerCase(), dtcs: [] });
          } else {
            throw e;
          }
        }
      }
      onProgress?.(candidates.length, candidates.length, candidates[candidates.length - 1]);
    } finally {
      await this.restoreHeaders();
      this.paused = false;
    }
    return results;
  }

  /** Run requests against single modules and always return to normal addressing. */
  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.isCan) throw new Error('This function needs a CAN connection.');
    this.paused = true;
    try {
      return await fn();
    } finally {
      await this.restoreHeaders();
      this.paused = false;
    }
  }

  /** Module request that treats silence and garbled replies as "no answer". */
  private async ask(hex: string, sid: number, timeoutMs = 2500): Promise<number[] | undefined> {
    try {
      return (await this.moduleRequest(hex, sid, timeoutMs))?.data;
    } catch (e) {
      if (e instanceof ElmError && e.kind !== 'NOT_OPEN') return undefined;
      throw e;
    }
  }

  /** Data of UDS ReadDataByIdentifier, without `62 <did>`. */
  private async readDid(did: string): Promise<number[] | undefined> {
    const d = await this.ask(`22${did}`, 0x22);
    return d?.[0] === 0x62 && toHex(d.slice(1, 3)).replace(' ', '') === did ? d.slice(3) : undefined;
  }

  private async didFrom(m: ModuleDef, did: string): Promise<number[] | undefined> {
    try {
      await this.selectModule(m);
    } catch (e) {
      if (e instanceof ElmError && e.kind !== 'NOT_OPEN') return undefined;
      throw e;
    }
    return this.readDid(did);
  }

  private async readPidBytes(pid: number): Promise<{ ecu: string; data: number[] } | undefined> {
    const res = await this.elm.requestOrEmpty(`01${pidHex(pid)}`, 2500).catch(() => []);
    const r = res.find((x) => x.data[0] === 0x41 && x.data[1] === pid);
    return r && { ecu: r.ecu, data: r.data.slice(2) };
  }

  /** Every mileage clue the car offers. Read only: this app has no function that changes a mileage. */
  async readMileage(make: string | undefined): Promise<MileageData> {
    const has = (pid: number) => !!this.info?.supportedPids.includes(pid);
    const out: MileageData = { readings: [], vins: [], obdVin: this.info?.vin };
    const word = async (pid: number) => {
      const b = has(pid) ? (await this.readPidBytes(pid))?.data : undefined;
      return b && b.length >= 2 ? b[0] * 256 + b[1] : undefined;
    };
    if (has(0xa6)) {
      const r = await this.readPidBytes(0xa6);
      if (r && r.data.length >= 4) out.readings.push({ source: 'Engine computer (standard odometer value)', km: (r.data[0] * 2 ** 24 + r.data[1] * 65536 + r.data[2] * 256 + r.data[3]) / 10, basis: 'standard', raw: toHex(r.data) });
    }
    out.sinceClear = await word(0x31);
    out.withMil = await word(0x21);
    if (has(0x7f)) {
      const r = await this.readPidBytes(0x7f);
      // Byte A bit 0: total run time supported; bytes B-E: seconds
      if (r && r.data.length >= 5 && r.data[0] & 1) out.engineHours = (r.data[1] * 2 ** 24 + r.data[2] * 65536 + r.data[3] * 256 + r.data[4]) / 3600;
    }
    if (!this.isCan) return out;
    return this.exclusive(async () => {
      for (const s of ODOMETER_SOURCES.filter((q) => make && q.makes.includes(make) && !this.info?.protocol.extended)) {
        const d = await this.didFrom(s.module, s.did);
        const km = d && s.km(d);
        // Empty or erased memory reads as 0 or FF FF FF.
        if (d && km && km < 3_000_000) out.readings.push({ source: s.module.name, km, basis: 'community', raw: toHex(d) });
      }
      for (const m of candidateModules(make, this.info?.protocol.extended)) {
        const d = await this.didFrom(m, 'F190');
        const vin = d && String.fromCharCode(...d).replace(/[^A-Z0-9]/g, '');
        if (vin?.length === 17) out.vins.push({ module: m.name, vin });
      }
      return out;
    });
  }

  /** Software identification: calibration IDs, verification numbers (CVN) and UDS part numbers of the engine computer. */
  async readEcuIdentity(): Promise<{ label: string; value: string }[]> {
    const out: { label: string; value: string }[] = [];
    const text = (b: number[]) => String.fromCharCode(...b.filter((c) => c >= 0x20 && c < 0x7f)).trim();
    const cal = await this.elm.requestOrEmpty('0904', 5000).catch(() => []);
    for (const r of cal) {
      if (r.data[0] !== 0x49 || r.data[1] !== 0x04 || !this.isCan) continue;
      for (let i = 3; i + 16 <= r.data.length; i += 16) out.push({ label: `Calibration ID (${r.ecu})`, value: text(r.data.slice(i, i + 16)) });
    }
    const cvn = await this.elm.requestOrEmpty('0906', 5000).catch(() => []);
    for (const r of cvn) {
      if (r.data[0] !== 0x49 || r.data[1] !== 0x06 || !this.isCan) continue;
      for (let i = 3; i + 4 <= r.data.length; i += 4) out.push({ label: `Calibration verification number (${r.ecu})`, value: toHex(r.data.slice(i, i + 4)).replace(/ /g, '') });
    }
    if (!this.isCan) return out;
    await this.exclusive(async () => {
      await this.selectModule(this.engineModule());
      for (const [did, label] of [['F187', 'Part number'], ['F191', 'Hardware number'], ['F188', 'Software number'], ['F189', 'Software version'], ['F197', 'System name']] as const) {
        const d = await this.readDid(did);
        if (d && text(d)) out.push({ label, value: text(d) });
      }
    });
    return out;
  }

  private engineModule(): ModuleDef {
    return candidateModules(undefined, this.info?.protocol.extended)[0];
  }

  /**
   * Read engine computer memory with the standard service 23 (ReadMemoryByAddress). Most road cars since about 2005
   * refuse it without the manufacturer's key; this app does not try to get around that.
   */
  async readMemory(start: number, length: number, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
    const hex = (n: number, digits: number) => n.toString(16).toUpperCase().padStart(digits, '0');
    return this.exclusive(async () => {
      await this.selectModule(this.engineModule());
      await this.ask('1003', 0x10); // extended session, optional
      const out = new Uint8Array(length);
      const forms = [(a: number, n: number) => `2314${hex(a, 8)}${hex(n, 2)}`, (a: number, n: number) => `23${hex(a, 6)}${hex(n, 2)}`];
      let form: ((a: number, n: number) => string) | undefined;
      let size = 0;
      let reason = 'the engine computer did not answer';
      for (const f of forms) {
        for (const n of [0x80, 0x40, 0x10]) {
          const d = await this.ask(f(start, Math.min(n, length)), 0x23);
          if (d?.[0] === 0x63 && d.length === Math.min(n, length) + 1) { form = f; size = n; break; }
          if (d?.[0] === 0x7f) reason = nrcText(d[2] ?? 0).toLowerCase();
        }
        if (form) break;
      }
      if (!form) throw new Error(`Direct reading is not possible on this car: ${reason}. Read the file with a professional flash tool and open it here.`);
      for (let at = 0; at < length;) {
        if (signal?.aborted) throw new Error('Reading was cancelled.');
        const n = Math.min(size, length - at);
        let part: number[] | undefined;
        for (let attempt = 0; attempt < 3 && !part; attempt++) {
          const d = await this.ask(form(start + at, n), 0x23, 4000);
          if (d?.[0] === 0x63 && d.length === n + 1) part = d.slice(1);
        }
        // Never hand out a file with holes.
        if (!part) throw new Error(`Reading stopped at address ${hex(start + at, 6)}: no valid answer after three tries. Nothing was saved.`);
        out.set(part, at);
        at += n;
        onProgress?.(at);
      }
      return out;
    });
  }

  async clearModule(module: ModuleDef): Promise<{ ok: boolean; reason?: string }> {
    if (!this.isCan) throw new Error('Module clear needs a CAN connection.');
    this.paused = true;
    try {
      await this.selectModule(module);
      const reply = await this.moduleRequest(UDS_CLEAR_DTC_REQUEST, 0x14, 5000);
      if (!reply) return { ok: false, reason: 'No response' };
      const uds = parseUdsClear(reply.data);
      if (uds.ok) return uds;
      const old = await this.moduleRequest(KWP_CLEAR_DTC_REQUEST, 0x14, 5000);
      return old && parseUdsClear(old.data).ok ? { ok: true } : uds;
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : 'Failed' };
    } finally {
      await this.restoreHeaders();
      this.paused = false;
    }
  }
}
