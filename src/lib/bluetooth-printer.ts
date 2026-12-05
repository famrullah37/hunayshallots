// Direct printing to Bluetooth (BLE) thermal printers with Web Bluetooth: Chrome on
// Android (and desktop Chrome), over HTTPS. Printers that only speak Bluetooth Classic
// (SPP) do not show up here; most cheap 58/80 mm printers also offer BLE.

// Minimal Web Bluetooth types (not in TypeScript's DOM lib).
type Characteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue(data: BufferSource): Promise<void>;
  writeValueWithoutResponse?(data: BufferSource): Promise<void>;
};
type Service = { getCharacteristics(): Promise<Characteristic[]> };
type Server = { connected: boolean; getPrimaryServices(): Promise<Service[]>; disconnect(): void };
type Device = { id: string; name?: string; gatt?: { connected: boolean; connect(): Promise<Server> } };
type Bluetooth = {
  requestDevice(options: { acceptAllDevices: boolean; optionalServices: string[] }): Promise<Device>;
  getDevices?(): Promise<Device[]>;
};

// GATT services used by common receipt printers (generic Chinese modules, ISSC, Xprinter, ...).
const PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
];

const SAVED_ID = "hunay.printer.id";
let device: Device | null = null;
let channel: Characteristic | null = null;

const bluetooth = () => (typeof navigator !== "undefined" ? (navigator as unknown as { bluetooth?: Bluetooth }).bluetooth : undefined);

export const isBluetoothSupported = () => Boolean(bluetooth());
export const printerName = () => (device ? device.name || "Printer Bluetooth" : null);

async function openChannel(d: Device): Promise<Characteristic> {
  if (!d.gatt) throw new Error("Perangkat ini bukan printer Bluetooth LE.");
  const server = await d.gatt.connect();
  for (const service of await server.getPrimaryServices()) {
    const chars = await service.getCharacteristics().catch(() => []);
    const writable = chars.find((c) => c.properties.writeWithoutResponse || c.properties.write);
    if (writable) return writable;
  }
  server.disconnect();
  throw new Error("Printer tidak dikenali (tidak ada jalur tulis). Coba printer lain atau pakai Cetak browser.");
}

/** Shows Chrome's device picker; needs a tap (user gesture). */
export async function pickPrinter(): Promise<string> {
  const bt = bluetooth();
  if (!bt) throw new Error("Browser ini tidak mendukung Bluetooth. Pakai Chrome di Android.");
  const d = await bt.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES });
  channel = await openChannel(d);
  device = d;
  localStorage.setItem(SAVED_ID, d.id);
  return printerName()!;
}

/**
 * Reconnects to the printer chosen earlier without the picker, where Chrome allows it
 * (getDevices). Returns false when the printer has to be picked again.
 */
export async function reconnectPrinter(): Promise<boolean> {
  if (device && channel && device.gatt?.connected) return true;
  try {
    if (!device) {
      const id = localStorage.getItem(SAVED_ID);
      const known = id && bluetooth()?.getDevices ? await bluetooth()!.getDevices!() : [];
      device = known.find((d) => d.id === id) ?? null;
    }
    if (!device) return false;
    channel = await openChannel(device);
    return true;
  } catch {
    channel = null;
    return false;
  }
}

export function forgetPrinter() {
  device = null;
  channel = null;
  localStorage.removeItem(SAVED_ID);
}

/** Sends bytes in small chunks: BLE packets are ~20-180 bytes and printer buffers are small. */
export async function printBytes(data: Uint8Array) {
  if (!(await reconnectPrinter()) || !channel) throw new Error("Printer belum terhubung.");
  const c = channel;
  const size = 100;
  for (let i = 0; i < data.length; i += size) {
    const chunk = data.slice(i, i + size);
    if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) {
      await c.writeValueWithoutResponse(chunk);
      await new Promise((r) => setTimeout(r, 20));
    } else {
      await c.writeValue(chunk);
    }
  }
}
