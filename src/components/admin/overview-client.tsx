"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, CalendarRange, CheckCircle2, CircleAlert, Minus, Package, ShoppingBag, TrendingDown, TrendingUp, Users, Wallet } from "lucide-react";
import { adminFetch } from "@/components/admin/api";
import { Alert, Card, Empty, inputCls, Loading, PageHeader, Stat, StatusBadge } from "@/components/admin/ui";
import { formatDateTime, formatRupiah } from "@/lib/format";
import {
  addDays,
  customRange,
  daysBetween,
  DEFAULT_PRESET,
  isPreset,
  presetRange,
  RANGE_PRESETS,
  rangeLabel,
  todayWib,
  type DateRange,
  type RangePreset,
} from "@/lib/date-range";

type Totals = { revenue: number; paid_orders: number; books: number; buyers: number };
type Overview = {
  range: DateRange & { chartFrom: string };
  previousRange: DateRange | null;
  period: Totals;
  previous: Totals | null;
  allTime: { revenue: number; paid_orders: number; books: number };
  toProcess: number;
  customers: number;
  byProduct: { name: string; qty: number }[];
  byStatus: Record<string, number>;
  daily: { day: string; orders: number; revenue: number; books: number }[];
  recent: { id: number; order_number: string; status: string; total: number; created_at: string; customer_name: string }[];
  setup: { integrations: { biteship: string; xendit: string; xenditWebhook: string; resend: string }; shipping: { ok: boolean; reason: string } };
};

/** Periode aktif dari URL: ?p=<preset> atau ?from=YYYY-MM-DD&to=YYYY-MM-DD (kustom). Default 30 hari. */
function useSelectedRange() {
  const sp = useSearchParams();
  const p = sp.get("p");
  const custom = customRange(sp.get("from"), sp.get("to"));
  const preset: RangePreset | "custom" = custom ? "custom" : isPreset(p) ? p : DEFAULT_PRESET;
  // Preset dihitung ulang dari "hari ini" setiap kali dibuka, jadi "30 hari" selalu 30 hari terakhir.
  const range = useMemo(() => (custom ? custom : presetRange(preset as RangePreset)), [custom?.from, custom?.to, preset]); // eslint-disable-line react-hooks/exhaustive-deps
  return { preset, range };
}

export function OverviewClient() {
  const router = useRouter();
  const { preset, range } = useSelectedRange();
  const [d, setD] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const query = `${range.from ? `from=${range.from}&` : ""}to=${range.to}`;

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tampilkan pemuatan saat periode berganti
    setErr("");
    adminFetch<Overview>(`/api/admin/overview?${query}`)
      .then((j) => alive && setD(j))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [query]);

  const choose = (p: RangePreset) => router.replace(p === DEFAULT_PRESET ? "/admin" : `/admin?p=${p}`, { scroll: false });
  const chooseCustom = (from: string, to: string) => router.replace(`/admin?from=${from}&to=${to}`, { scroll: false });

  return (
    <>
      <PageHeader title="Ringkasan" subtitle="Penjualan Buku Saku Manajer dari checkout situs" />
      <RangeFilter preset={preset} range={range} onPreset={choose} onCustom={chooseCustom} previous={d?.previousRange ?? null} loading={!d || d.range.to !== range.to || d.range.from !== range.from} />
      {err ? <Alert>{err}</Alert> : !d ? <Loading /> : <OverviewBody d={d} />}
    </>
  );
}

/* ───────────── Filter periode ───────────── */

function RangeFilter({
  preset,
  range,
  onPreset,
  onCustom,
  previous,
  loading,
}: {
  preset: RangePreset | "custom";
  range: DateRange;
  onPreset: (p: RangePreset) => void;
  onCustom: (from: string, to: string) => void;
  previous: DateRange | null;
  loading: boolean;
}) {
  const today = todayWib();
  const [open, setOpen] = useState(preset === "custom");
  const [from, setFrom] = useState(range.from ?? addDays(today, -29));
  const [to, setTo] = useState(range.to);
  const valid = customRange(from, to);
  const error = !from || !to ? "Isi kedua tanggal" : from > to ? "Tanggal awal harus sebelum tanggal akhir" : !valid ? "Periode maksimal 5 tahun" : "";

  const pill = (active: boolean) =>
    `shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition ${active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`;

  return (
    <section aria-label="Periode laporan" className="mb-6 rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="group" aria-label="Pilih periode">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => {
                setOpen(false);
                onPreset(p.id);
              }}
              className={pill(preset === p.id)}
            >
              {p.label}
            </button>
          ))}
          <button type="button" aria-pressed={preset === "custom"} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${pill(preset === "custom")} inline-flex items-center gap-1.5`}>
            <CalendarRange className="size-4" aria-hidden="true" /> Kustom
          </button>
        </div>
        <p className="w-full px-1 text-sm text-slate-600 lg:w-auto" aria-live="polite">
          <span className="font-semibold text-slate-900">{rangeLabel(range)}</span>
          {range.from && <span className="text-slate-500"> · {daysBetween(range.from, range.to)} hari</span>}
          {loading && <span className="ml-2 text-xs text-slate-400">memuat…</span>}
        </p>
      </div>

      {open && (
        <form
          className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onCustom(from, to);
          }}
        >
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Dari tanggal</span>
            <input type="date" className={`${inputCls} w-44`} value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Sampai tanggal</span>
            <input type="date" className={`${inputCls} w-44`} value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} required />
          </label>
          <button type="submit" disabled={!valid} className="h-[42px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40">
            Terapkan
          </button>
          {error && <p className="w-full text-xs text-rose-700">{error}</p>}
          <p className="w-full text-xs text-slate-500">Tanggal mengikuti waktu Indonesia Barat (WIB); tanggal akhir ikut dihitung.</p>
        </form>
      )}
      {previous && (
        <p className="mt-2 px-1 text-xs text-slate-500">
          Perubahan (▲/▼) dibandingkan periode sebelumnya yang sama panjang: {rangeLabel(previous)}.
        </p>
      )}
    </section>
  );
}

/** Perubahan dibanding periode sebelumnya. */
function Delta({ now, prev }: { now: number; prev: number | null | undefined }) {
  if (prev == null) return null;
  if (prev === 0 && now === 0) return <span className="inline-flex items-center gap-1 text-slate-500"><Minus className="size-3.5" aria-hidden="true" /> sama (0)</span>;
  if (prev === 0) return <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><TrendingUp className="size-3.5" aria-hidden="true" /> naik dari 0</span>;
  const pct = ((now - prev) / prev) * 100;
  const up = pct >= 0;
  const txt = `${up ? "+" : ""}${pct.toFixed(Math.abs(pct) < 10 ? 1 : 0).replace(".", ",")}%`;
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${pct === 0 ? "text-slate-500" : up ? "text-emerald-700" : "text-rose-700"}`}>
      {pct === 0 ? <Minus className="size-3.5" aria-hidden="true" /> : up ? <TrendingUp className="size-3.5" aria-hidden="true" /> : <TrendingDown className="size-3.5" aria-hidden="true" />}
      {txt}
    </span>
  );
}

function OverviewBody({ d }: { d: Overview }) {
  const span = daysBetween(d.range.chartFrom, d.range.to);
  const monthly = span > 92;
  // Isi 0 untuk hari/bulan tanpa penjualan.
  const buckets = monthly
    ? (() => {
        const out: { key: string; label: string; title: string; revenue: number; orders: number; books: number }[] = [];
        let cur = `${d.range.chartFrom.slice(0, 7)}-01`;
        while (cur <= d.range.to) {
          const ym = cur.slice(0, 7);
          const rows = d.daily.filter((x) => x.day.startsWith(ym));
          const dt = new Date(`${cur}T00:00:00Z`);
          out.push({
            key: ym,
            label: dt.toLocaleDateString("id-ID", { month: "short", timeZone: "UTC" }),
            title: dt.toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }),
            revenue: rows.reduce((n, x) => n + x.revenue, 0),
            orders: rows.reduce((n, x) => n + x.orders, 0),
            books: rows.reduce((n, x) => n + x.books, 0),
          });
          const [y, m] = ym.split("-").map(Number);
          cur = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
        }
        return out;
      })()
    : [...Array(Math.max(1, span))].map((_, i) => {
        const key = addDays(d.range.chartFrom, i);
        const row = d.daily.find((x) => x.day === key);
        return {
          key,
          label: String(Number(key.slice(8))),
          title: new Date(`${key}T00:00:00Z`).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
          revenue: row?.revenue || 0,
          orders: row?.orders || 0,
          books: row?.books || 0,
        };
      });
  const max = Math.max(1, ...buckets.map((x) => x.revenue));
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 16));
  const p = d.period;
  const prev = d.previous;
  const topProduct = d.byProduct.length > 1 ? d.byProduct[0] : null;

  const checks = [
    { ok: d.setup.integrations.xendit !== "missing", label: `Xendit secret key${d.setup.integrations.xendit === "test" ? " (mode TEST)" : ""}`, fix: "Isi XENDIT_SECRET_KEY di hPanel" },
    { ok: d.setup.integrations.xenditWebhook !== "missing", label: "Token webhook Xendit", fix: "Isi XENDIT_WEBHOOK_TOKEN di hPanel" },
    { ok: d.setup.integrations.biteship !== "missing", label: `Biteship API key${d.setup.integrations.biteship === "test" ? " (mode TEST)" : ""}`, fix: "Isi BITESHIP_API_KEY di hPanel" },
    { ok: d.setup.integrations.resend !== "missing", label: "Resend API key (email notifikasi)", fix: "Isi RESEND_API_KEY di hPanel & verifikasi domain humplus.com di Resend", href: "/admin/settings" },
    { ok: d.setup.shipping.ok, label: "Asal pengiriman, kurir & berat produk", fix: d.setup.shipping.reason, href: d.setup.shipping.reason.includes("Berat") ? "/admin/products" : "/admin/settings" },
  ];
  const allOk = checks.every((c) => c.ok);

  return (
    <>
      {!allOk && (
        <Card title="Persiapan toko" className="mb-6">
          <ul className="grid gap-3 sm:grid-cols-2">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-3 rounded-xl bg-slate-50 p-3">
                {c.ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <CircleAlert className="mt-0.5 size-5 shrink-0 text-amber-600" />}
                <div className="text-sm">
                  <p className="font-semibold text-slate-900">{c.label}</p>
                  {!c.ok &&
                    (c.href ? (
                      <Link href={c.href} className="text-slate-600 underline underline-offset-2">
                        {c.fix}
                      </Link>
                    ) : (
                      <p className="text-slate-600">{c.fix}</p>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Stat
          label="Pendapatan"
          value={formatRupiah(p.revenue)}
          sub={<><Delta now={p.revenue} prev={prev?.revenue} />{prev ? " · " : ""}semua waktu {formatRupiah(d.allTime.revenue)}</>}
          icon={<Wallet className="size-5" />}
        />
        <Stat
          label="Buku terjual"
          value={`${p.books.toLocaleString("id-ID")} buku`}
          sub={
            <>
              <Delta now={p.books} prev={prev?.books} />
              {prev ? " · " : ""}dari {p.paid_orders} pesanan · semua waktu {d.allTime.books.toLocaleString("id-ID")}
              {topProduct && <span className="block truncate">Terlaris: {topProduct.name} ({topProduct.qty})</span>}
            </>
          }
          icon={<BookOpen className="size-5" />}
        />
        <Stat
          label="Pesanan dibayar"
          value={p.paid_orders}
          sub={<><Delta now={p.paid_orders} prev={prev?.paid_orders} />{prev ? " · " : ""}semua waktu {d.allTime.paid_orders}</>}
          icon={<ShoppingBag className="size-5" />}
        />
        <Stat label="Perlu diproses" value={d.toProcess} sub="Saat ini · dibayar, belum diproses" icon={<Package className="size-5" />} />
        <Stat label="Pelanggan" value={d.customers} sub={`Total · ${p.buyers} pembeli di periode ini`} icon={<Users className="size-5" />} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card title={monthly ? "Pendapatan per bulan" : "Pendapatan per hari"}>
          {/* Kolom harus meregang setinggi h-48 (tanpa items-end) dan batang diposisikan absolut di dasar wadahnya:
              tinggi persen pada elemen biasa di wadah yang tingginya tidak pasti dihitung 0 → grafik tampak kosong. */}
          <div className={`flex h-48 ${buckets.length > 45 ? "gap-px" : "gap-1.5"}`} role="img" aria-label={`Grafik pendapatan ${monthly ? "per bulan" : "per hari"}, ${rangeLabel(d.range)}`}>
            {buckets.map((x, i) => (
              <div key={x.key} className="group flex flex-1 flex-col items-center gap-1.5">
                <div className="relative w-full flex-1">
                  <div
                    className="absolute inset-x-0 bottom-0 rounded-t-md bg-slate-900 transition group-hover:bg-amber-500"
                    style={{ height: `${Math.max(2, (x.revenue / max) * 100)}%`, opacity: x.revenue ? 1 : 0.15 }}
                    title={`${x.title}: ${formatRupiah(x.revenue)} · ${x.books} buku · ${x.orders} pesanan`}
                  />
                </div>
                <span className="h-3 text-[10px] leading-3 text-slate-400 tabular-nums">{i % labelEvery === 0 ? x.label : ""}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Status pesanan" action={<span className="text-xs text-slate-500">dibuat di periode ini</span>}>
          <ul className="space-y-2.5">
            {["pending_payment", "paid", "processing", "shipped", "completed", "expired", "cancelled"].map((s) => (
              <li key={s} className="flex items-center justify-between">
                <StatusBadge status={s} />
                <Link href={`/admin/orders?status=${s}`} className="text-sm font-semibold text-slate-900 tabular-nums hover:underline">
                  {d.byStatus[s] || 0}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Pesanan terbaru" className="mt-6" action={<Link href="/admin/orders" className="text-sm font-semibold text-slate-700 hover:underline">Lihat semua</Link>}>
        {d.recent.length === 0 ? (
          <Empty title="Belum ada pesanan" text="Pesanan dari checkout situs akan muncul di sini." />
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {d.recent.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <Link href={`/admin/order?id=${o.id}`} className="font-mono font-semibold text-slate-900 hover:underline">
                        {o.order_number}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{o.customer_name}</td>
                    <td className="px-5 py-3"><StatusBadge status={o.status} /></td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatRupiah(o.total)}</td>
                    <td className="hidden px-5 py-3 text-right text-slate-500 md:table-cell">{formatDateTime(o.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
