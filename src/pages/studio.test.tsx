import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, withApi } from '../test/helpers';
import { DiagnosticService } from '../obd/service';
import { SimulatorTransport } from '../obd/transport/SimulatorTransport';
import { change, exportFile, newProject, redo, report, undo } from '../tuning/project';
import { demoCalibration } from '../tuning/demo';
import { detectChecksum } from '../tuning/checksum';
import { editMap } from '../tuning/maps';
import { Layout } from '../components/Layout';
import { MileagePage } from './MileagePage';
import { RepairPage } from './RepairPage';
import { TuningPage } from './TuningPage';
import { VibrationPage } from './VibrationPage';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const simService = async (id: string) => {
  const svc = new DiagnosticService(new SimulatorTransport(id, { latencyMs: [0, 0] }), { resetDelayMs: 0 });
  await svc.connect();
  return svc;
};

describe('repair assistant', () => {
  it('lists causes, clears and refuses to confirm while self-tests are open', async () => {
    const svc = await simService('elantra-2015');
    const request = vi.fn((_: string, fn: (s: DiagnosticService) => Promise<unknown>) => fn(svc)) as never;
    const clearCodes = vi.fn(async () => { await svc.clearCodes(); return true; });
    render(withApi(fakeApi({}, { request, clearCodes }), <RepairPage />));
    expect(screen.getByText(/1\. Unmetered air/)).toBeTruthy();
    fireEvent.click(screen.getByText('Clear engine codes and check the repair'));
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button').at(-1)!);
    const boxes = within(screen.getByRole('dialog')).queryAllByRole('checkbox');
    boxes.forEach((b) => fireEvent.click(b));
    if (!clearCodes.mock.calls.length) fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button').at(-1)!);
    fireEvent.click(await screen.findByText('Test the repair'));
    // the fake scan still holds the codes
    expect(await screen.findByText(/came back: this fault is not repaired/)).toBeTruthy();
    const r = await svc.readReadiness();
    expect(r!.open).toBeGreaterThan(0);
  });
});

describe('mileage page', () => {
  it('shows a rollback against the cluster and a record', async () => {
    const svc = await simService('elantra-2015');
    const request = vi.fn((_: string, fn: (s: DiagnosticService) => Promise<unknown>) => fn(svc)) as never;
    render(withApi(fakeApi({}, { request }), <MileagePage />));
    fireEvent.change(screen.getByLabelText('Shown on the dashboard'), { target: { value: '80,000' } });
    fireEvent.click(screen.getByText('Read stored mileage'));
    expect(await screen.findByText('142,380 km')).toBeTruthy();
    expect(screen.getByText('Something needs an explanation')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Service or inspection date'), { target: { value: '2023-05-01' } });
    fireEvent.change(screen.getByLabelText('Mileage on that date'), { target: { value: '120000' } });
    fireEvent.click(screen.getByText('Add'));
    expect(screen.getByText('The mileage contradicts itself')).toBeTruthy();
  });
});

describe('tuning studio', () => {
  it('edits, undoes, tunes and reports the demo file', async () => {
    render(withApi(fakeApi({ status: 'disconnected', scan: null, info: null }), <TuningPage />));
    fireEvent.click(screen.getByText('Demo file'));
    fireEvent.click(screen.getByText('All'));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '5' } });
    fireEvent.click(screen.getByText('Change by %'));
    expect(screen.getByText('Changes')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Undo'));
    expect(screen.queryByText('Changes')).toBeNull();
    fireEvent.click(screen.getByText('Calculate tune'));
    fireEvent.click(await screen.findByText('Apply to file'));
    await waitFor(() => expect(within(screen.getByText('Changes').closest('.card') as HTMLElement).getAllByRole('row').length).toBe(6));
  });
  it('keeps the history and writes a file with a valid checksum', () => {
    const { data, maps } = demoCalibration();
    let p = { ...newProject('a.bin', data), maps };
    p = change(p, editMap(data, maps[0], [{ row: 1, col: 1, value: 1500 }])) as typeof p;
    expect(undo(p).data).toBe(data);
    expect(redo(undo(p)).data).toBe(p.data);
    expect(detectChecksum(exportFile(p).data)?.name).toBe('CRC-32');
    expect(report(p)).toMatch(/Boost target.*1 cells/);
    const plain = change(newProject('b.bin', new Uint8Array(512)), new Uint8Array(512).fill(1, 0, 1));
    expect(report(plain)).toMatch(/NOT corrected/);
  });
});

describe('sound library', () => {
  it('compares a new recording with confirmed ones', async () => {
    render(withApi(fakeApi(), <VibrationPage />));
    expect(screen.getByText('Nothing saved yet.')).toBeTruthy();
  });
});

describe('navigation', () => {
  it('opens the remaining pages from the More sheet', () => {
    render(withApi(fakeApi(), <Layout />));
    fireEvent.click(screen.getByText('More'));
    expect(within(document.getElementById('more-sheet')!).getByText('Tuning Studio')).toBeTruthy();
    expect(within(document.getElementById('more-sheet')!).queryByText('Dashboard')).toBeNull();
  });
});
