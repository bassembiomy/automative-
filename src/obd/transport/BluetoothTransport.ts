import type { Transport } from './Transport';

/** GATT profiles used by BLE ELM327 adapters. Clones differ, so characteristics are picked by their properties. */
const SERVICES = [
  0xfff0, // OBDLink CX, Veepeak BLE and most clones
  0xffe0, // HM-10 style modules
  0x18f0, // vLinker / iCar style
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // vLinker, Carista
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip transparent UART
];

interface Characteristic extends EventTarget {
  properties: { notify: boolean; indicate: boolean; write: boolean; writeWithoutResponse: boolean };
  value?: DataView;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse?(d: BufferSource): Promise<void>;
  writeValueWithoutResponse?(d: BufferSource): Promise<void>;
  writeValue?(d: BufferSource): Promise<void>;
}
interface Device extends EventTarget {
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{ getPrimaryServices(): Promise<{ getCharacteristics(): Promise<Characteristic[]> }[]> }>;
    disconnect(): void;
  };
}
interface Bluetooth {
  requestDevice(o: { acceptAllDevices?: boolean; optionalServices?: (string | number)[] }): Promise<Device>;
}

const api = (): Bluetooth | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as { bluetooth?: Bluetooth }).bluetooth);
export const isBluetoothSupported = (): boolean => !!api();

/** Bluetooth Low Energy adapters: Android phones and computers with Chrome or Edge. */
export class BluetoothTransport implements Transport {
  readonly kind = 'bluetooth' as const;
  private device: Device | null = null;
  private tx: Characteristic | null = null;
  private listeners = new Set<(chunk: string) => void>();
  private decoder = new TextDecoder();
  private writes: Promise<void> = Promise.resolve();
  private opened = false;

  get isOpen(): boolean {
    return this.opened;
  }

  async open(): Promise<void> {
    const bt = api();
    if (!bt) throw new Error('Bluetooth is not available in this browser. Use Chrome on Android, Windows or macOS.');
    this.device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
    if (!this.device.gatt) throw new Error('This Bluetooth device cannot be used.');
    this.device.addEventListener('gattserverdisconnected', () => { this.opened = false; });
    try {
      const server = await this.device.gatt.connect();
      for (const service of await server.getPrimaryServices()) {
        const chars = await service.getCharacteristics();
        const rx = chars.find((c) => c.properties.notify || c.properties.indicate);
        const tx = chars.find((c) => c !== rx && (c.properties.write || c.properties.writeWithoutResponse)) ?? chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        if (!rx || !tx) continue;
        rx.addEventListener('characteristicvaluechanged', () => {
          if (!rx.value) return;
          const text = this.decoder.decode(rx.value, { stream: true });
          this.listeners.forEach((l) => l(text));
        });
        await rx.startNotifications();
        this.tx = tx;
        this.opened = true;
        return;
      }
    } catch (e) {
      await this.close();
      throw e;
    }
    await this.close();
    throw new Error('No serial service was found. This is not a Bluetooth LE ELM327 adapter.');
  }

  write(data: string): Promise<void> {
    const job = this.writes.then(async () => {
      const tx = this.tx;
      if (!tx || !this.opened) throw new Error('Bluetooth adapter is not connected');
      const bytes = new TextEncoder().encode(data);
      // The default BLE packet carries 20 bytes.
      for (let i = 0; i < bytes.length; i += 20) {
        const part = bytes.slice(i, i + 20);
        if (tx.properties.write && tx.writeValueWithResponse) await tx.writeValueWithResponse(part);
        else if (tx.writeValueWithoutResponse) await tx.writeValueWithoutResponse(part);
        else if (tx.writeValue) await tx.writeValue(part);
        else throw new Error('Bluetooth adapter cannot be written to');
      }
    });
    this.writes = job.catch(() => undefined);
    return job;
  }

  onData(cb: (chunk: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  async close(): Promise<void> {
    this.opened = false;
    this.listeners.clear();
    this.tx = null;
    try {
      this.device?.gatt?.disconnect();
    } catch {
      /* already gone */
    }
    this.device = null;
  }
}
