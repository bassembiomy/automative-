import { afterEach, describe, expect, it, vi } from 'vitest';
import { BluetoothTransport } from './BluetoothTransport';
import { ch340Divisor, ftdiDivisor, WebUsbTransport } from './WebUsbTransport';

const nav = navigator as unknown as Record<string, unknown>;
const stub = (key: string, value: unknown) => Object.defineProperty(nav, key, { value, configurable: true });
afterEach(() => { delete nav.bluetooth; delete nav.usb; });

class Char extends EventTarget {
  value?: DataView;
  written: string[] = [];
  constructor(readonly properties: Record<string, boolean>) { super(); }
  startNotifications = vi.fn(async () => undefined);
  writeValueWithResponse = async (d: Uint8Array) => { this.written.push(new TextDecoder().decode(d)); };
  say(text: string) { this.value = new DataView(new TextEncoder().encode(text).buffer); this.dispatchEvent(new Event('characteristicvaluechanged')); }
}

describe('BluetoothTransport', () => {
  it('finds the serial characteristics, splits long writes and joins notifications', async () => {
    const rx = new Char({ notify: true });
    const tx = new Char({ write: true });
    const battery = new Char({ notify: true });
    const device = Object.assign(new EventTarget(), { gatt: { connect: async () => ({ getPrimaryServices: async () => [{ getCharacteristics: async () => [battery] }, { getCharacteristics: async () => [rx, tx] }] }), disconnect: vi.fn() } });
    stub('bluetooth', { requestDevice: async () => device });
    const t = new BluetoothTransport();
    await t.open();
    const got: string[] = [];
    t.onData((c) => got.push(c));
    await t.write('ATFCSH 18DA10F1 0123456789\r');
    expect(tx.written.every((w) => w.length <= 20)).toBe(true);
    expect(tx.written.join('')).toBe('ATFCSH 18DA10F1 0123456789\r');
    rx.say('ELM327 ');
    rx.say('v1.5\r>');
    expect(got.join('')).toBe('ELM327 v1.5\r>');
    device.dispatchEvent(new Event('gattserverdisconnected'));
    expect(t.isOpen).toBe(false);
  });

  it('explains a device without a serial service', async () => {
    const device = Object.assign(new EventTarget(), { gatt: { connect: async () => ({ getPrimaryServices: async () => [] }), disconnect: vi.fn() } });
    stub('bluetooth', { requestDevice: async () => device });
    await expect(new BluetoothTransport().open()).rejects.toThrow(/not a Bluetooth LE ELM327/);
  });
});

describe('WebUsbTransport', () => {
  it('computes the documented divisors', () => {
    expect(ftdiDivisor(9600)).toEqual({ value: 0x4138, index: 0 });
    expect(ftdiDivisor(38400)).toEqual({ value: 0xc04e, index: 0 });
    expect(ftdiDivisor(115200)).toEqual({ value: 0x001a, index: 0 });
    expect(ch340Divisor(38400)[0] & 0xff00).toBe(0x6400);
    expect(ch340Divisor(115200)[0] & 0xff00).toBe(0xcc00);
  });

  it('strips the FTDI status bytes of every packet', async () => {
    const packet = (s: string) => [1, 0x60, ...new TextEncoder().encode(s)];
    const first = packet('A'.repeat(62));
    const queue = [Uint8Array.from([...first, ...packet('B>')])];
    const dev = {
      vendorId: 0x0403, productId: 0x6001, opened: true,
      configuration: { interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 255, endpoints: [{ endpointNumber: 1, direction: 'in', type: 'bulk', packetSize: 64 }, { endpointNumber: 2, direction: 'out', type: 'bulk', packetSize: 64 }] } }] },
      open: async () => undefined, close: async () => undefined, claimInterface: async () => undefined, controlTransferOut: vi.fn(async () => undefined), transferOut: vi.fn(async () => undefined),
      transferIn: async () => {
        await new Promise((r) => setTimeout(r, 5));
        const b = queue.shift();
        if (!b) throw new Error('gone');
        return { data: new DataView(b.buffer) };
      },
    };
    stub('usb', { requestDevice: async () => dev });
    const t = new WebUsbTransport(38400);
    await t.open();
    let got = '';
    t.onData((c) => { got += c; });
    await vi.waitFor(() => expect(got).toBe(`${'A'.repeat(62)}B>`));
    await vi.waitFor(() => expect(t.isOpen).toBe(false));
  });
});
