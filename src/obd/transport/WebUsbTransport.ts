import type { Transport } from './Transport';
import { DEFAULT_BAUD } from './Transport';

interface UsbEndpoint { endpointNumber: number; direction: 'in' | 'out'; type: string; packetSize: number }
interface UsbDevice {
  vendorId: number;
  productId: number;
  opened: boolean;
  configuration: { interfaces: { interfaceNumber: number; alternate: { interfaceClass: number; endpoints: UsbEndpoint[] } }[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  controlTransferOut(s: UsbSetup, d?: BufferSource): Promise<unknown>;
  transferIn(ep: number, len: number): Promise<{ data?: DataView; status?: string }>;
  transferOut(ep: number, d: BufferSource): Promise<unknown>;
}
interface UsbSetup { requestType: 'vendor' | 'class'; recipient: 'device' | 'interface'; request: number; value: number; index: number }
interface Usb { requestDevice(o: { filters: { vendorId: number }[] }): Promise<UsbDevice> }

const FTDI = 0x0403;
const CP210X = 0x10c4;
const CH340 = 0x1a86;
const PL2303 = 0x067b;

const api = (): Usb | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as { usb?: Usb }).usb);
export const isWebUsbSupported = (): boolean => !!api();

/** FTDI baud divisor for a 3 MHz clock with 1/8 steps (FT232R / FT-X). */
export function ftdiDivisor(baud: number): { value: number; index: number } {
  const eighths = Math.round(24_000_000 / baud);
  const frac = [0, 3, 2, 4, 1, 5, 6, 7][eighths & 7];
  const d = (eighths >> 3) | (frac << 14);
  return { value: d & 0xffff, index: (d >> 16) & 1 };
}

/** CH340 baud registers 0x1312 and 0x0F2C. */
export function ch340Divisor(baud: number): [number, number] {
  let factor = Math.floor(1532620800 / baud);
  let div = 3;
  while (factor > 0xfff0 && div > 0) {
    factor >>= 3;
    div--;
  }
  factor = 0x10000 - factor;
  return [(factor & 0xff00) | div | 0x80, factor & 0xff];
}

/**
 * USB adapters on Android phones through an OTG cable, where Web Serial shows no wired ports.
 * Talks to the USB-serial chip directly (FTDI, CP210x, CH340).
 */
export class WebUsbTransport implements Transport {
  readonly kind = 'usb' as const;
  private dev: UsbDevice | null = null;
  private listeners = new Set<(chunk: string) => void>();
  private decoder = new TextDecoder();
  private inEp?: UsbEndpoint;
  private outEp?: UsbEndpoint;
  private opened = false;
  private iface = 0;

  constructor(private baud: number = DEFAULT_BAUD) {}

  get isOpen(): boolean {
    return this.opened;
  }

  async open(): Promise<void> {
    const usb = api();
    if (!usb) throw new Error('USB access is not available in this browser. Use Chrome on Android.');
    const dev = await usb.requestDevice({ filters: [FTDI, CP210X, CH340, PL2303].map((vendorId) => ({ vendorId })) });
    if (dev.vendorId === PL2303) throw new Error('Adapters with a PL2303 chip are not supported on phones. Use a computer or a Bluetooth adapter.');
    this.dev = dev;
    try {
      await dev.open();
      if (!dev.configuration) await dev.selectConfiguration(1);
      const itf = dev.configuration?.interfaces.find((i) => ['in', 'out'].every((d) => i.alternate.endpoints.some((e) => e.type === 'bulk' && e.direction === d)));
      if (!itf) throw new Error('The USB adapter has no serial interface.');
      this.iface = itf.interfaceNumber;
      await dev.claimInterface(this.iface);
      this.inEp = itf.alternate.endpoints.find((e) => e.type === 'bulk' && e.direction === 'in');
      this.outEp = itf.alternate.endpoints.find((e) => e.type === 'bulk' && e.direction === 'out');
      await this.setup(dev);
    } catch (e) {
      await this.close();
      throw e;
    }
    this.opened = true;
    void this.pump(dev);
  }

  private async setup(dev: UsbDevice): Promise<void> {
    const out = (request: number, value: number, index: number, recipient: UsbSetup['recipient'] = 'device', data?: BufferSource) =>
      dev.controlTransferOut({ requestType: 'vendor', recipient, request, value, index }, data);
    if (dev.vendorId === FTDI) {
      const port = this.iface + 1;
      const d = ftdiDivisor(this.baud);
      await out(0, 0, port); // reset
      await out(3, d.value, d.index);
      await out(4, 8, port); // 8N1
      await out(2, 0, port); // no flow control
      await out(1, 0x0303, port); // DTR and RTS on
    } else if (dev.vendorId === CP210X) {
      await out(0x00, 1, this.iface, 'interface'); // enable
      const b = new DataView(new ArrayBuffer(4));
      b.setUint32(0, this.baud, true);
      await out(0x1e, 0, this.iface, 'interface', b.buffer);
      await out(0x03, 0x0800, this.iface, 'interface'); // 8N1
      await out(0x07, 0x0303, this.iface, 'interface'); // DTR and RTS on
    } else {
      const [a, b] = ch340Divisor(this.baud);
      await out(0xa1, 0, 0); // initialise
      await out(0x9a, 0x1312, a);
      await out(0x9a, 0x0f2c, b);
      await out(0x9a, 0x2518, 0x00c3); // 8N1, receiver and transmitter on
      await out(0xa4, 0xff9f, 0); // DTR and RTS on (active low)
    }
  }

  private async pump(dev: UsbDevice): Promise<void> {
    const ep = this.inEp!;
    try {
      while (this.opened) {
        const r = await dev.transferIn(ep.endpointNumber, ep.packetSize * 8);
        if (!r.data?.byteLength) continue;
        let bytes = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
        if (dev.vendorId === FTDI) {
          // Every FTDI packet starts with two status bytes.
          const clean: number[] = [];
          for (let i = 0; i < bytes.length; i += ep.packetSize) clean.push(...bytes.subarray(i + 2, i + ep.packetSize));
          bytes = Uint8Array.from(clean);
        }
        if (!bytes.length) continue;
        const text = this.decoder.decode(bytes, { stream: true });
        this.listeners.forEach((l) => l(text));
      }
    } catch {
      // unplugged or closed
    } finally {
      this.opened = false;
    }
  }

  async write(data: string): Promise<void> {
    if (!this.dev || !this.opened || !this.outEp) throw new Error('USB adapter is not open');
    await this.dev.transferOut(this.outEp.endpointNumber, new TextEncoder().encode(data));
  }

  onData(cb: (chunk: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  async close(): Promise<void> {
    this.opened = false;
    this.listeners.clear();
    try {
      await this.dev?.close();
    } catch {
      /* already gone */
    }
    this.dev = null;
  }
}
