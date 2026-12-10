/**
 * Rentang tanggal laporan dashboard (hari kalender WIB, UTC+7) — modul murni, dipakai klien & server.
 * Tanggal berupa teks "YYYY-MM-DD"; batas atas inklusif (to = hari terakhir yang ikut dihitung).
 */

export const RANGE_PRESETS = [
  { id: "today", label: "Hari ini" },
  { id: "yesterday", label: "Kemarin" },
  { id: "7d", label: "7 hari" },
  { id: "30d", label: "30 hari" },
  { id: "this_month", label: "Bulan ini" },
  { id: "last_month", label: "Bulan lalu" },
  { id: "90d", label: "90 hari" },
  { id: "this_year", label: "Tahun ini" },
  { id: "all", label: "Semua waktu" },
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number]["id"];
export const DEFAULT_PRESET: RangePreset = "30d";
/** Periode kustom terpanjang (hari) agar query tetap ringan. */
export const MAX_RANGE_DAYS = 366 * 5;

export type DateRange = { from: string | null; to: string }; // from null = sejak awal

const DAY = 86_400_000;
const WIB = 7 * 3_600_000;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isYmd(s: unknown): s is string {
  if (typeof s !== "string" || !YMD_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
export const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const todayWib = (now: number = Date.now()) => new Date(now + WIB).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;

export function isPreset(v: unknown): v is RangePreset {
  return typeof v === "string" && RANGE_PRESETS.some((p) => p.id === v);
}

/** Rentang untuk preset, relatif terhadap hari ini (WIB). */
export function presetRange(p: RangePreset, now: number = Date.now()): DateRange {
  const t = todayWib(now);
  const y = t.slice(0, 4);
  const firstOfMonth = `${t.slice(0, 7)}-01`;
  switch (p) {
    case "today":
      return { from: t, to: t };
    case "yesterday":
      return { from: addDays(t, -1), to: addDays(t, -1) };
    case "7d":
      return { from: addDays(t, -6), to: t };
    case "30d":
      return { from: addDays(t, -29), to: t };
    case "90d":
      return { from: addDays(t, -89), to: t };
    case "this_month":
      return { from: firstOfMonth, to: t };
    case "last_month": {
      const end = addDays(firstOfMonth, -1);
      return { from: `${end.slice(0, 7)}-01`, to: end };
    }
    case "this_year":
      return { from: `${y}-01-01`, to: t };
    case "all":
      return { from: null, to: t };
  }
}

/** Validasi periode kustom. null bila tidak valid (urutan terbalik, tanggal tidak ada, terlalu panjang). */
export function customRange(from: unknown, to: unknown): DateRange | null {
  if (!isYmd(from) || !isYmd(to) || from > to) return null;
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return null;
  return { from, to };
}

/** Batas UTC [start, end) untuk query database (nilai disimpan dalam UTC). */
export function utcBounds(r: DateRange): { start: Date | null; end: Date } {
  return {
    start: r.from ? new Date(Date.parse(`${r.from}T00:00:00Z`) - WIB) : null,
    end: new Date(Date.parse(`${addDays(r.to, 1)}T00:00:00Z`) - WIB),
  };
}

/** Periode pembanding dengan panjang sama tepat sebelum periode ini (null untuk "semua waktu"). */
export function previousRange(r: DateRange): DateRange | null {
  if (!r.from) return null;
  const n = daysBetween(r.from, r.to);
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
}

const fmt = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("id-ID", { ...o, timeZone: "UTC" });

/** "1–10 Des 2026", "28 Nov – 10 Des 2026", "10 Des 2026", "Sejak awal – 10 Des 2026". */
export function rangeLabel(r: DateRange) {
  const full = (d: string) => fmt(d, { day: "numeric", month: "short", year: "numeric" });
  if (!r.from) return `Sejak awal – ${full(r.to)}`;
  if (r.from === r.to) return full(r.to);
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  const sameMonth = r.from.slice(0, 7) === r.to.slice(0, 7);
  if (sameMonth) return `${Number(r.from.slice(8))}–${full(r.to)}`;
  return `${fmt(r.from, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" })} – ${full(r.to)}`;
}
