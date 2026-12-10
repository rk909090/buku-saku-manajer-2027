import type { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "@/lib/db";
import { json, withAdmin } from "@/lib/shop/http";
import { integrationStatus } from "@/lib/shop/env";
import { getSettings } from "@/lib/shop/settings";
import { listProducts, shippingReady } from "@/lib/shop/orders";
import { customRange, isYmd, previousRange, todayWib, utcBounds, type DateRange } from "@/lib/date-range";

const PAID = "('paid','processing','shipped','completed')";
/** Jumlah buku per pesanan (semua item). */
const BOOKS = "(SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi WHERE oi.order_id = o.id)";

type PeriodTotals = { revenue: number; paid_orders: number; books: number; buyers: number };

/**
 * Ringkasan dashboard untuk periode ?from=YYYY-MM-DD&to=YYYY-MM-DD (hari WIB, inklusif); tanpa from = sejak awal.
 * "Terjual" = pesanan berstatus dibayar/diproses/dikirim/selesai, dihitung menurut waktu pembayaran (paid_at).
 * Perlu diproses & jumlah pelanggan selalu kondisi saat ini (tidak tergantung periode).
 */
export async function GET(request: NextRequest) {
  return withAdmin(request, async () => {
    const sp = request.nextUrl.searchParams;
    const to = sp.get("to");
    const from = sp.get("from");
    let range: DateRange;
    if (from) {
      // Periode bertanggal awal: kedua tanggal wajib valid, awal ≤ akhir, maks. 5 tahun.
      const r = customRange(from, to);
      if (!r) return json({ error: "Periode tidak valid (format YYYY-MM-DD, tanggal awal ≤ akhir, maks. 5 tahun)" }, 400);
      range = r;
    } else {
      // Tanpa tanggal awal = sejak awal (semua waktu) sampai `to` (default hari ini).
      if (to && !isYmd(to)) return json({ error: "Tanggal akhir tidak valid (format YYYY-MM-DD)" }, 400);
      range = { from: null, to: to || todayWib() };
    }
    const pool = getPool();
    const b = utcBounds(range);
    const startSql = b.start ? "AND o.paid_at >= ?" : "";

    const periodTotals = async (bounds: { start: Date | null; end: Date }): Promise<PeriodTotals> => {
      const [[row]] = (await pool.query(
        `SELECT COALESCE(SUM(o.total),0) AS revenue, COUNT(*) AS paid_orders, COALESCE(SUM(${BOOKS}),0) AS books,
                COUNT(DISTINCT o.customer_id) AS buyers
           FROM orders o
          WHERE o.status IN ${PAID} ${bounds.start ? "AND o.paid_at >= ?" : ""} AND o.paid_at < ?`,
        bounds.start ? [bounds.start, bounds.end] : [bounds.end]
      )) as unknown as [[Record<string, number | string>]];
      return { revenue: Number(row.revenue), paid_orders: Number(row.paid_orders), books: Number(row.books), buyers: Number(row.buyers) };
    };

    const prevRange = previousRange(range);
    const [period, previous] = await Promise.all([periodTotals(b), prevRange ? periodTotals(utcBounds(prevRange)) : Promise.resolve(null)]);

    // Sepanjang waktu & kondisi saat ini.
    const [[all]] = (await pool.query(
      `SELECT COALESCE(SUM(CASE WHEN o.status IN ${PAID} THEN o.total END),0) AS revenue_all,
              SUM(o.status IN ${PAID}) AS paid_orders_all,
              COALESCE(SUM(CASE WHEN o.status IN ${PAID} THEN ${BOOKS} END),0) AS books_all,
              SUM(o.status = 'paid') AS to_process
         FROM orders o`
    )) as unknown as [[Record<string, number | string>]];
    const [[cust]] = (await pool.query("SELECT COUNT(*) AS n FROM customers")) as unknown as [[{ n: number }]];

    // Per produk (bila suatu saat ada lebih dari satu buku).
    const [byProduct] = await pool.query<RowDataPacket[]>(
      `SELECT oi.name, SUM(oi.quantity) AS qty
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status IN ${PAID} ${startSql} AND o.paid_at < ?
        GROUP BY oi.product_id, oi.name ORDER BY qty DESC`,
      b.start ? [b.start, b.end] : [b.end]
    );

    // Status pesanan yang DIBUAT pada periode ini.
    const [byStatus] = await pool.query<RowDataPacket[]>(
      `SELECT o.status, COUNT(*) AS n FROM orders o WHERE ${b.start ? "o.created_at >= ? AND" : ""} o.created_at < ? GROUP BY o.status`,
      b.start ? [b.start, b.end] : [b.end]
    );

    // Penjualan per hari (WIB) pada periode ini.
    const [daily] = await pool.query<RowDataPacket[]>(
      // Tanggal WIB sebagai teks "YYYY-MM-DD" agar tidak bergeser oleh zona waktu proses Node saat diubah ke Date.
      `SELECT DATE_FORMAT(CONVERT_TZ(o.paid_at,'+00:00','+07:00'),'%Y-%m-%d') AS day, COUNT(*) AS orders,
              SUM(o.total) AS revenue, SUM(${BOOKS}) AS books
         FROM orders o WHERE o.status IN ${PAID} ${startSql} AND o.paid_at < ?
        GROUP BY day ORDER BY day`,
      b.start ? [b.start, b.end] : [b.end]
    );
    // "Semua waktu": grafik dimulai dari hari penjualan pertama.
    const chartFrom = range.from ?? (daily[0]?.day ? String(daily[0].day) : range.to);

    const [recent] = await pool.query<RowDataPacket[]>(
      `SELECT o.id, o.order_number, o.status, o.total, o.created_at, c.name AS customer_name
         FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.id DESC LIMIT 8`
    );
    const [settings, products] = await Promise.all([getSettings(), listProducts(false)]);
    const ship = shippingReady(products.filter((p) => p.active), settings);

    return json({
      range: { ...range, chartFrom },
      previousRange: prevRange,
      period,
      previous,
      allTime: {
        revenue: Number(all.revenue_all || 0),
        paid_orders: Number(all.paid_orders_all || 0),
        books: Number(all.books_all || 0),
      },
      toProcess: Number(all.to_process || 0),
      customers: Number(cust.n),
      byProduct: byProduct.map((r) => ({ name: String(r.name), qty: Number(r.qty) })),
      byStatus: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])),
      daily: daily.map((d) => ({ day: String(d.day), orders: Number(d.orders), revenue: Number(d.revenue), books: Number(d.books) })),
      recent,
      setup: {
        integrations: integrationStatus(),
        shipping: ship,
      },
    });
  });
}
