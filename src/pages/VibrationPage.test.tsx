import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VibrationPage } from './VibrationPage';
import { BASE_CONDITIONS, synthesize } from '../vibration/synth';
import { fakeApi, withApi } from '../test/helpers';

const long = { timeout: 8000 };

function fakeDecoder(decode: () => Promise<unknown>) {
  vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = decode; });
}
const audio = () => new File(['x'], 'my car.m4a', { type: 'audio/mp4' });

afterEach(() => vi.unstubAllGlobals());

describe('VibrationPage', () => {
  it('analyses a simulated sample, says it is simulated and marks the chart row', async () => {
    const user = userEvent.setup();
    render(withApi(fakeApi(), <VibrationPage />));
    await user.click(screen.getByRole('button', { name: 'Misfire' }));
    expect(await screen.findByText('Where the fault may come from', undefined, long)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^1 ?Misfire \/ one weak cylinder/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/not a recording of a real car/)).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Misfire/ })).getByText('Matches')).toBeInTheDocument();
    // the scanned car's codes do not belong to a simulated sound
    expect(screen.queryByText(/Supported by stored trouble code/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Engine speed/), '0');
    expect(screen.getByText(/details above changed/)).toBeInTheDocument();
  }, 15_000);

  it('decodes an uploaded file, uses the louder channel and the codes of the scanned car', async () => {
    const good = synthesize('misfire', BASE_CONDITIONS, 22050, 6);
    const channels = [new Float32Array(good.length), good];
    fakeDecoder(async () => ({ numberOfChannels: 2, sampleRate: 22050, getChannelData: (i: number) => channels[i] }));
    const user = userEvent.setup();
    render(withApi(fakeApi(), <VibrationPage />));
    await user.type(screen.getByLabelText(/Engine speed/), '800');
    await user.upload(screen.getByLabelText('Audio file'), audio());
    expect(await screen.findByText(/Supported by stored trouble code P0301/, undefined, long)).toBeInTheDocument();
    expect(screen.queryByText(/not a recording of a real car/)).not.toBeInTheDocument();
  }, 15_000);

  it('explains unreadable files and wrong input', async () => {
    fakeDecoder(async () => { throw new Error('nope'); });
    const user = userEvent.setup();
    render(withApi(fakeApi(), <VibrationPage />));
    await user.upload(screen.getByLabelText('Audio file'), audio());
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be read as audio/);
    await user.type(screen.getByLabelText(/Engine speed/), '50');
    fakeDecoder(async () => ({ numberOfChannels: 1, sampleRate: 22050, getChannelData: () => new Float32Array(22050 * 6) }));
    await user.upload(screen.getByLabelText('Audio file'), audio());
    expect(await screen.findByText(/between 300 and 9000 rpm/)).toBeInTheDocument();
  });

  it('fills in the live engine speed on request', async () => {
    const user = userEvent.setup();
    render(withApi(fakeApi({ live: { running: true, pids: [0x0c], values: { 0x0c: 812 }, series: {} } }), <VibrationPage />));
    await user.click(screen.getByRole('button', { name: 'Use live 812' }));
    expect(screen.getByLabelText(/Engine speed/)).toHaveValue(812);
  });
});
