"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { saveAccount } from "@/actions/accounts";
import { ACCOUNT_TYPES } from "@/lib/accounts";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

export type AccountValues = {
  id: string;
  name: string;
  type: string;
  bankName: string | null;
  accountNumber: string | null;
  holderName: string | null;
  qrisPayload: string | null;
  sortOrder: number;
  showOnInvoice: boolean | null;
};

/** Add or edit an account. The QRIS for the POS is set in its own section (QrisForm). */
export default function AccountForm({ account }: { account?: AccountValues }) {
  return (
    <ActionForm action={saveAccount} className="space-y-3">
      <Fields account={account} />
    </ActionForm>
  );
}

function Fields({ account }: { account?: AccountValues }) {
  const [type, setType] = useState(account?.type ?? "bank");
  return (
    <>
      {account && <input type="hidden" name="id" value={account.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Nama akun</span>
          <input name="name" required maxLength={80} defaultValue={account?.name} placeholder="mis. Kas Toko, BCA Usaha" className={field} />
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Jenis</span>
          <select name="type" value={type} onChange={(e) => setType(e.target.value)} className={field}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.icon} {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {type !== "tunai" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="block text-xs text-gray-500 mb-1">{type === "bank" ? "Bank" : "Penyedia"}</span>
            <input name="bankName" maxLength={60} defaultValue={account?.bankName ?? ""} placeholder={type === "bank" ? "BCA" : "DANA / GoPay"} className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">No. rekening / akun</span>
            <input
              name="accountNumber"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={30}
              defaultValue={account?.accountNumber ?? ""}
              // Digits only: letters, spaces and dashes are removed while typing.
              onInput={(e) => {
                e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "");
              }}
              placeholder="hanya angka"
              title="Hanya angka"
              className={field}
            />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">Atas nama</span>
            <input name="holderName" maxLength={80} defaultValue={account?.holderName ?? ""} className={field} />
          </label>
          <label className="sm:col-span-3 flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" name="showOnInvoice" value="1" defaultChecked={!!account?.showOnInvoice} className="mt-0.5 accent-green-600" />
            <span>
              <strong>Tampil di invoice</strong>{" "}
              <span className="text-gray-500">
                — rekening tujuan transfer untuk pembeli. Jangan centang rekening pribadi, e-wallet internal atau saldo penjual
                marketplace.
              </span>
            </span>
          </label>
        </div>
      )}

      <div className="flex items-end gap-3">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Urutan</span>
          <input name="sortOrder" type="number" defaultValue={account?.sortOrder ?? 0} className={`${field} w-24`} />
        </label>
        <SubmitButton className="px-5 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
          {account ? "Simpan" : "Tambah akun"}
        </SubmitButton>
      </div>
    </>
  );
}
