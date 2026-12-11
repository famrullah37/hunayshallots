import ExcelJS from "exceljs";
import { requirePermission } from "@/actions/auth";
import { getSalesBetween } from "@/actions/sales";
import { getProductCosts } from "@/actions/costs";
import { logActivity } from "@/lib/activity";
import { CHANNEL_LABELS, salesByProduct } from "@/lib/sales";
import { MARKETPLACE_STATUSES, LOCAL_STATUSES, STATUSES } from "@/lib/status";
import type { StockChannel } from "@/lib/stock";
import { resolvePeriod, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";

const RP = '"Rp" #,##0;[Red]-"Rp" #,##0';
const statusLabel = (s: string) =>
  [...STATUSES, ...LOCAL_STATUSES, ...MARKETPLACE_STATUSES].find((x) => x.value === s)?.label ?? s;

/** Sales report of the chosen period as an Excel file: per product, per order line, per channel. */
export async function GET(req: Request) {
  await requirePermission("viewFinance");
  const params = new URL(req.url).searchParams;
  const range = resolvePeriod(params.get("period") ?? "month", params.get("from") ?? undefined, params.get("to") ?? undefined);
  const [{ sales, products }, costs] = await Promise.all([getSalesBetween(range.start, range.end), getProductCosts()]);
  const nameById = new Map(products.map((p) => [p.id, p.nameId]));
  const channel = (c: string) => CHANNEL_LABELS[c as StockChannel] ?? c;

  const wb = new ExcelJS.Workbook();
  wb.creator = "Hunay Admin";
  wb.created = new Date();
  const title = `Penjualan ${range.from} s/d ${range.to}`;

  const sheet = (name: string, columns: { header: string; key: string; width: number; money?: boolean }[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
    ws.getCell("A1").value = `${title} · ${name}`;
    ws.getCell("A1").font = { bold: true, size: 13 };
    ws.getRow(3).values = columns.map((c) => c.header);
    ws.getRow(3).font = { bold: true };
    ws.getRow(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5E9" } };
    columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.key = c.key;
      col.width = c.width;
      if (c.money) col.numFmt = RP;
    });
    return ws;
  };

  // 1. Per product
  const ws1 = sheet("Per Produk", [
    { header: "Produk", key: "name", width: 40 },
    { header: "Terjual (pcs)", key: "qty", width: 13 },
    { header: "Nilai jual", key: "value", width: 16, money: true },
    { header: "Potongan marketplace", key: "fee", width: 20, money: true },
    { header: "Bersih", key: "net", width: 16, money: true },
    { header: "HPP / pcs", key: "hpp", width: 13, money: true },
    { header: "Total HPP", key: "hppTotal", width: 16, money: true },
    { header: "Laba kotor", key: "profit", width: 16, money: true },
    { header: "Margin", key: "margin", width: 10 },
  ]);
  for (const p of salesByProduct(sales, nameById)) {
    const hpp = costs.get(p.productId);
    const fee = Math.round(p.fee);
    const profit = hpp === undefined ? null : p.value - fee - hpp * p.quantity;
    ws1.addRow({
      name: p.name,
      qty: p.quantity,
      value: p.value,
      fee,
      net: p.value - fee,
      hpp: hpp ?? "HPP belum diisi",
      hppTotal: hpp === undefined ? null : hpp * p.quantity,
      profit,
      margin: profit !== null && p.value > 0 ? profit / p.value : null,
    });
  }
  ws1.getColumn("margin").numFmt = "0.0%";
  const n1 = ws1.rowCount;
  if (n1 > 3) {
    const total = ws1.addRow({ name: "TOTAL" });
    for (const k of ["qty", "value", "fee", "net", "hppTotal", "profit"]) {
      const col = ws1.getColumn(k).letter;
      total.getCell(k).value = { formula: `SUM(${col}4:${col}${n1})` };
    }
    total.font = { bold: true };
  }

  // 2. Detail: one row per item per order
  const ws2 = sheet("Detail", [
    { header: "Tanggal", key: "date", width: 12 },
    { header: "Kanal", key: "channel", width: 18 },
    { header: "No. pesanan", key: "number", width: 26 },
    { header: "Status", key: "status", width: 13 },
    { header: "Lunas", key: "paid", width: 8 },
    { header: "Produk", key: "name", width: 40 },
    { header: "Qty", key: "qty", width: 7 },
    { header: "Harga", key: "price", width: 14, money: true },
    { header: "Subtotal", key: "subtotal", width: 16, money: true },
  ]);
  for (const s of [...sales].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    for (const i of s.items) {
      ws2.addRow({
        date: toWibDate(s.date),
        channel: channel(s.channel),
        number: s.number,
        status: statusLabel(s.status),
        paid: s.paid ? "Ya" : "Belum",
        name: nameById.get(i.productId) ?? i.name,
        qty: i.quantity,
        price: i.price,
        subtotal: i.price * i.quantity,
      });
    }
  }
  ws2.autoFilter = { from: "A3", to: `I${Math.max(ws2.rowCount, 3)}` };

  // 3. Per channel
  const ws3 = sheet("Per Kanal", [
    { header: "Kanal", key: "channel", width: 20 },
    { header: "Pesanan", key: "count", width: 10 },
    { header: "Nilai jual", key: "value", width: 16, money: true },
    { header: "Potongan", key: "fee", width: 14, money: true },
    { header: "Sudah lunas", key: "paid", width: 16, money: true },
    { header: "Belum lunas", key: "unpaid", width: 16, money: true },
  ]);
  for (const c of Object.keys(CHANNEL_LABELS) as StockChannel[]) {
    const list = sales.filter((s) => s.channel === c);
    if (list.length === 0) continue;
    const sum = (l: typeof list) => l.reduce((t, s) => t + s.value, 0);
    ws3.addRow({
      channel: channel(c),
      count: list.length,
      value: sum(list),
      fee: list.reduce((t, s) => t + s.fee, 0),
      paid: sum(list.filter((s) => s.paid)),
      unpaid: sum(list.filter((s) => !s.paid)),
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  await logActivity("pesanan", "export Excel", `${title} · ${sales.length} pesanan`);
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="penjualan-${range.from}_${range.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
