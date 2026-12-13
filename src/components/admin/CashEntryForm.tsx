"use client";

import { useState } from "react";
import Link from "next/link";
import CashReceiptTable from "@/components/admin/CashReceiptTable";

/** Stock items a purchase can be added to (Bahan baku / Kemasan). */
export type StockOption = { id: string; name: string; kind: string; unit: string };

/** A vendor as picked in the Pengeluaran table (from Data vendor). */
export type VendorOption = {
  name: string;
  contactPerson: string | null;
  phone: string | null;
  paymentTerms: string | null;
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
};

/** Products a Barang dagangan purchase can restock (name + selling price). */
export type TradeProduct = { name: string; price: number };

/**
 * Recording cash, like a cash book: a Pengeluaran tab (one vendor receipt, several lines) and a
 * Pemasukan tab, each a table (CashReceiptTable). The entry point the cash pages use.
 */
export default function CashEntryForm({
  isAdmin,
  finance = isAdmin,
  today,
  materials = [],
  accounts = [],
  defaultAccountId,
  vendors = [],
  tradeProducts = [],
}: {
  isAdmin: boolean;
  /** Admin or keuangan: every category (capital, loans, equipment …) and new vendors. */
  finance?: boolean;
  today: string;
  materials?: StockOption[];
  /** Kas / bank accounts to pick from (none = the book is not split by account yet). */
  accounts?: { id: string; name: string; cash?: boolean }[];
  defaultAccountId?: string;
  /** Active vendors from Data vendor. */
  vendors?: VendorOption[];
  tradeProducts?: TradeProduct[];
}) {
  // Two tabs: money out (one vendor per receipt) and money in. Both stay mounted, so switching
  // tabs keeps what was typed.
  const [tab, setTab] = useState<"out" | "in">("out");
  const shared = { isAdmin, finance, today, materials, accounts, defaultAccountId, vendors, tradeProducts };
  const tabClass = (t: "out" | "in") =>
    `rounded-md px-5 py-1.5 text-sm font-semibold ${
      tab === t ? (t === "out" ? "bg-red-600 text-white" : "bg-green-700 text-white") : "text-gray-600 hover:text-gray-900"
    }`;
  return (
    <div className="mb-8">
      <div className="mb-3 inline-flex rounded-lg bg-gray-100 p-1" role="tablist" aria-label="Jenis catatan">
        <button type="button" role="tab" aria-selected={tab === "out"} onClick={() => setTab("out")} className={tabClass("out")}>
          Pengeluaran
        </button>
        <button type="button" role="tab" aria-selected={tab === "in"} onClick={() => setTab("in")} className={tabClass("in")}>
          Pemasukan
        </button>
      </div>
      <div hidden={tab !== "out"}>
        <p className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
          🏦 Belanja ke vendor yang dibayar <strong>transfer bank</strong>: pilih &quot;🏦 Transfer bank&quot; di Dibayar dari. Notanya
          dicatat sebagai hutang dan otomatis diajukan ke Direktur; setelah ditransfer, pembayarannya masuk Kas dengan tanda 🏦 PJ-….
          Biaya tanpa vendor (gaji, listrik) lewat{" "}
          <Link href="/admin/pengajuan" className="font-semibold underline">
            Pengajuan pembayaran
          </Link>
          .
        </p>
        <CashReceiptTable type="out" {...shared} />
      </div>
      <div hidden={tab !== "in"}>
        <CashReceiptTable type="in" {...shared} />
      </div>
    </div>
  );
}
