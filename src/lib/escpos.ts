// Builds an ESC/POS byte stream for 58 mm / 80 mm thermal printers (the command set
// almost every cheap Bluetooth receipt printer understands).

import type { PosReceipt } from "@/actions/marketplace";
import { PAYMENT_METHODS } from "@/lib/status";

export type PaperWidth = 58 | 80;
/** Characters per line in the default font. */
const COLUMNS: Record<PaperWidth, number> = { 58: 32, 80: 48 };

const ESC = 0x1b;
const GS = 0x1d;

/** Printers use a single-byte code page: keep plain ASCII, drop emoji and accents. */
function ascii(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[×]/g, "x")
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "");
}

class Writer {
  private bytes: number[] = [];
  constructor(readonly cols: number) {}
  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  text(s: string) {
    for (const ch of ascii(s)) this.bytes.push(ch.charCodeAt(0));
    return this;
  }
  line(s = "") {
    return this.text(s).raw(0x0a);
  }
  align(a: "left" | "center" | "right") {
    return this.raw(ESC, 0x61, a === "left" ? 0 : a === "center" ? 1 : 2);
  }
  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  /** Double width and height. */
  big(on: boolean) {
    return this.raw(GS, 0x21, on ? 0x11 : 0x00);
  }
  rule() {
    return this.line("-".repeat(this.cols));
  }
  /** Left text and right text on one line; long left text wraps above. */
  pair(left: string, right: string) {
    const l = ascii(left);
    const r = ascii(right);
    const room = this.cols - r.length - 1;
    if (l.length <= room) return this.line(l + " ".repeat(this.cols - l.length - r.length) + r);
    this.wrap(l);
    return this.line(" ".repeat(this.cols - r.length) + r);
  }
  wrap(s: string) {
    const words = ascii(s).split(/\s+/);
    let cur = "";
    for (const w of words) {
      if ((cur ? cur.length + 1 : 0) + w.length > this.cols) {
        if (cur) this.line(cur);
        cur = w.slice(0, this.cols);
      } else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) this.line(cur);
    return this;
  }
  build() {
    return new Uint8Array(this.bytes);
  }
}

const num = (n: number) => n.toLocaleString("id-ID");

export function receiptBytes(r: PosReceipt, paper: PaperWidth): Uint8Array {
  const w = new Writer(COLUMNS[paper]);
  const method = PAYMENT_METHODS.find((m) => m.value === r.paymentMethod)?.label ?? r.paymentMethod;
  const date = new Date(r.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

  w.raw(ESC, 0x40); // reset
  w.align("center").bold(true).big(true).line("HUNAY").big(false).bold(false);
  w.line("Bawang Goreng").line(date);
  w.align("left").rule();
  w.line(`No   : ${r.receiptNo}`);
  w.line(`Kasir: ${r.cashier}`);
  if (r.customerName) w.line(`Nama : ${r.customerName}`);
  w.rule();
  for (const i of r.items) {
    w.wrap(i.name);
    w.pair(`  ${i.quantity} x ${num(i.price)}`, num(i.price * i.quantity));
  }
  w.rule();
  if (r.voucher) {
    w.pair("Subtotal", `Rp ${num(r.subtotal)}`);
    w.pair(`Voucher ${r.voucher.code}`, `-Rp ${num(r.voucher.discount)}`);
  }
  w.bold(true).pair("TOTAL", `Rp ${num(r.total)}`).bold(false);
  w.pair(method, `Rp ${num(r.cashReceived ?? r.total)}`);
  if (r.change !== null) w.pair("Kembali", `Rp ${num(r.change)}`);
  w.rule();
  w.align("center").line("Terima kasih").line("bawanghunay.com");
  w.raw(0x0a, 0x0a, 0x0a); // feed past the tear bar
  w.raw(GS, 0x56, 0x42, 0x00); // cut (ignored by printers without a cutter)
  return w.build();
}

/** Short test page after connecting. */
export function testBytes(paper: PaperWidth): Uint8Array {
  const w = new Writer(COLUMNS[paper]);
  w.raw(ESC, 0x40).align("center").bold(true).line("HUNAY - tes printer").bold(false);
  w.line(`Kertas ${paper} mm`).align("left").rule().line("Printer siap dipakai.").raw(0x0a, 0x0a, 0x0a);
  return w.build();
}
