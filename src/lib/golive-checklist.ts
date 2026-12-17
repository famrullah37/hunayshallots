// Go-live checks that cannot be read from the data: ticked by hand on /admin/settings/golive.

export const MANUAL_CHECKS: { id: string; label: string; hint: string }[] = [
  { id: "training", label: "Semua staf sudah dilatih dan membaca Panduan Admin", hint: "kasir, keuangan, produksi, direktur: masing-masing mencoba menunya sendiri" },
  { id: "printer", label: "Printer struk POS sudah dicoba (cetak & Bluetooth)", hint: "satu transaksi percobaan, lalu dibatalkan sebelum reset" },
  { id: "prices", label: "Harga jual, harga reseller & HPP semua produk dicek owner", hint: "Produk → ubah; harga reseller masih rancangan" },
  { id: "bank", label: "No. rekening & QRIS di Akun kas/bank dicek benar", hint: "QRIS dicoba scan sekali" },
  { id: "admin_password", label: "Password admin utama (.env) diganti dan tidak dibagikan", hint: "setiap staf memakai akunnya sendiri" },
  { id: "key_backup", label: "Cadangan DATA_ENCRYPTION_KEY disimpan di tempat aman (di luar VPS)", hint: "tanpa kunci ini no. rekening tidak bisa dibaca lagi" },
  { id: "db_backup", label: "Backup database pertama dibuat dan disimpan di luar VPS", hint: "pg_dump, sampai backup otomatis (Backlog #22) ada" },
  { id: "count", label: "Hitung fisik semua stok (bahan, curah, kemasan, produk jadi)", hint: "dilakukan setelah reset, sebelum mengisi Stok Awal" },
];
