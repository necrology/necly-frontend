import React from "react";

/**
 * Komponen skeleton bersama untuk seluruh halaman dashboard.
 *
 * Prinsip:
 * - Dimensi (tinggi header, metric card, toolbar, tinggi baris tabel) dibuat sama
 *   dengan konten akhir supaya tidak ada layout shift saat data selesai dimuat.
 * - Halaman memakai skeleton ini sebagai early return saat `loading`, jadi yang
 *   terlihat adalah kerangka halaman penuh (header, metric card, toolbar, tabel)
 *   dengan tinggi yang sama seperti konten akhir — bukan spinner penuh layar.
 * - Semua visual skeleton diberi `aria-hidden` dan hanya satu teks status untuk
 *   pembaca layar, sehingga tidak ada narasi ganda saat loading.
 * - Pembungkus tabel memakai `.table-scroll` sehingga skeleton aman di mobile
 *   (tidak menimbulkan overflow horizontal pada halaman).
 */

/** Tinggi baris tabel dashboard (padding 14px + isi 15px + border) — dipakai agar
 * jumlah baris skeleton bisa disamakan dengan jumlah baris konten akhir. */
export const DASHBOARD_TABLE_ROW_HEIGHT = 52;

/**
 * Jumlah baris skeleton default.
 *
 * Data per halaman di dashboard diambil 50–100 baris sekaligus (lihat
 * `per_page` pada masing-masing halaman). Merender 100 baris skeleton membuat
 * halaman memanjang dan berat di mobile, jadi skeleton memakai jumlah baris
 * yang setara area terlihat pertama (~10 baris) dan panel tabel diberi
 * `min-height` sebesar sisa baris tersebut supaya tinggi akhir tetap sama.
 */
export const DASHBOARD_SKELETON_ROWS = 10;

/** Lebar kolom skeleton per indeks, meniru variasi lebar kolom asli. */
const columnWidths = [85, 65, 55, 45, 70, 50, 60, 40, 50];

interface DashboardSkeletonFrameProps {
  children: React.ReactNode;
  label: string;
  showHeader?: boolean;
  titleWidth?: number;
  descriptionWidth?: number;
  actionWidth?: number;
  actionCount?: number;
}

function DashboardSkeletonFrame({
  children,
  label,
  showHeader = true,
  titleWidth = 220,
  descriptionWidth = 340,
  actionWidth = 110,
  actionCount = 1,
}: DashboardSkeletonFrameProps) {
  return (
    <div className="dashboard-page" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="animate-pulse" aria-hidden="true">
        {showHeader && (
          <div
            style={{
              marginBottom: 20,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div className="skeleton" style={{ width: titleWidth, maxWidth: "100%", height: 28, marginBottom: 8, borderRadius: 4 }} />
              <div className="skeleton" style={{ width: descriptionWidth, maxWidth: "100%", height: 16, borderRadius: 4 }} />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {Array.from({ length: actionCount }).map((_, index) => (
                <div key={index} className="skeleton" style={{ width: actionWidth, height: 32, borderRadius: 6, flexShrink: 0 }} />
              ))}
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

function MetricCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <section
      className="metric-grid"
      style={{ marginBottom: 20 }}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="skeleton" style={{ width: "60%", height: 14, borderRadius: 3 }} />
          <div className="skeleton" style={{ width: "100%", height: 28, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: "80%", height: 12, borderRadius: 3 }} />
        </div>
      ))}
    </section>
  );
}

interface DashboardTableSkeletonProps {
  /** Jumlah baris skeleton. Default `DASHBOARD_SKELETON_ROWS`. */
  rows?: number;
  /** Jumlah kolom tabel asli (termasuk kolom aksi). */
  columns?: number;
  showToolbar?: boolean;
  /** Jumlah kontrol filter di toolbar selain input pencarian. */
  toolbarFilters?: number;
  hasMetricCards?: boolean;
  metricCardCount?: number;
  /** Tampilkan baris banner demo (hanya halaman yang punya banner demo). */
  showDemoBanner?: boolean;
  /** Tampilkan satu baris notice/informasi di atas toolbar. */
  showNotice?: boolean;
  /** Jumlah tombol aksi pada page header. */
  headerActionCount?: number;
  label?: string;
}

export function DashboardTableSkeleton({
  rows = DASHBOARD_SKELETON_ROWS,
  columns = 5,
  showToolbar = true,
  toolbarFilters = 1,
  hasMetricCards = false,
  metricCardCount = 4,
  showDemoBanner = false,
  showNotice = false,
  headerActionCount = 1,
  label = "Memuat data dashboard…",
}: DashboardTableSkeletonProps) {
  return (
    <DashboardSkeletonFrame label={label} actionCount={headerActionCount}>
      {showDemoBanner && <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 6, marginBottom: 16 }} />}
      {showNotice && <div className="skeleton" style={{ width: "100%", height: 44, borderRadius: 6, marginBottom: 16 }} />}
      {hasMetricCards && <MetricCardsSkeleton count={metricCardCount} />}

      {showToolbar && (
        <div className="toolbar" style={{ marginBottom: 16 }}>
          <div className="skeleton" style={{ flex: "1 1 280px", maxWidth: 320, height: 36, borderRadius: 6 }} />
          {Array.from({ length: toolbarFilters }).map((_, index) => (
            <div key={index} className="skeleton" style={{ width: 140, height: 36, borderRadius: 6, flexShrink: 0 }} />
          ))}
          <div className="skeleton" style={{ width: 80, height: 16, borderRadius: 4, marginLeft: "auto", flexShrink: 0 }} />
        </div>
      )}

      <section className="card table-panel">
        <div className="table-scroll">
          <table className="data-table" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
            <thead>
              <tr>
                {Array.from({ length: columns }).map((_, index) => (
                  <th key={index} style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)" }}>
                    <div className="skeleton" style={{ width: `${55 + ((index * 13) % 35)}%`, height: 14, borderRadius: 3 }} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }).map((_, rowIndex) => (
                <tr key={rowIndex}>
                  {Array.from({ length: columns }).map((_, colIndex) => (
                    <td
                      key={colIndex}
                      style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", height: DASHBOARD_TABLE_ROW_HEIGHT }}
                    >
                      <div
                        className="skeleton"
                        style={{
                          width: `${columnWidths[colIndex % columnWidths.length]}%`,
                          height: 15,
                          borderRadius: 3,
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </DashboardSkeletonFrame>
  );
}

/**
 * Baris skeleton untuk tabel yang sudah dirender (mis. panel "Pesanan terbaru"
 * di halaman ringkasan dashboard). Dipakai agar area tabel tidak kosong saat
 * data masih dimuat, tanpa mengganti seluruh isi halaman dengan skeleton.
 */
export function DashboardTableBodySkeleton({
  rows = 5,
  columns = 6,
  label = "Memuat data…",
}: {
  rows?: number;
  columns?: number;
  label?: string;
}) {
  return (
    <>
      <tr>
        <td colSpan={columns} style={{ padding: 0, border: 0 }}>
          <span className="sr-only">{label}</span>
        </td>
      </tr>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <tr key={rowIndex} aria-hidden="true">
          {Array.from({ length: columns }).map((_, colIndex) => (
            <td key={colIndex} style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)" }}>
              <div
                className="skeleton"
                style={{
                  width: `${columnWidths[colIndex % columnWidths.length]}%`,
                  height: 15,
                  borderRadius: 3,
                }}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Skeleton baris daftar aktivitas (judul + subjudul + waktu). */
export function DashboardActivityListSkeleton({ rows = 4, label = "Memuat aktivitas…" }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="animate-pulse" aria-hidden="true" style={{ display: "grid", gap: 12 }}>
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div className="skeleton" style={{ width: 8, height: 8, borderRadius: 999, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 6 }}>
              <div className="skeleton" style={{ width: "70%", height: 12, borderRadius: 3 }} />
              <div className="skeleton" style={{ width: "45%", height: 10, borderRadius: 3 }} />
            </div>
            <div className="skeleton" style={{ width: 48, height: 10, borderRadius: 3, flexShrink: 0 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardCardGridSkeleton({
  count = 4,
  label = "Memuat data dashboard…",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <DashboardSkeletonFrame label={label}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(240px, 100%), 1fr))", gap: 16 }}>
        {Array.from({ length: count }).map((_, index) => (
          <div
            key={index}
            className="card"
            style={{ padding: 20, height: 120, display: "flex", flexDirection: "column", justifyContent: "space-between" }}
          >
            <div className="skeleton" style={{ width: "50%", height: 14, borderRadius: 3 }} />
            <div className="skeleton" style={{ width: "80%", height: 24, borderRadius: 4 }} />
            <div className="skeleton" style={{ width: "40%", height: 12, borderRadius: 3 }} />
          </div>
        ))}
      </div>
    </DashboardSkeletonFrame>
  );
}

export function DashboardDetailSkeleton({ label = "Memuat detail…" }: { label?: string }) {
  return (
    <DashboardSkeletonFrame label={label} showHeader={false}>
      <div style={{ display: "grid", gap: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div className="skeleton" style={{ width: 180, maxWidth: "100%", height: 24, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: 90, height: 32, borderRadius: 6 }} />
        </div>
        <div className="card" style={{ padding: 24, display: "grid", gap: 16 }}>
          <div className="skeleton" style={{ width: "40%", height: 20, borderRadius: 4 }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))", gap: 16 }}>
            <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 4 }} />
            <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 4 }} />
          </div>
          <div className="skeleton" style={{ width: "100%", height: 80, borderRadius: 4 }} />
        </div>
      </div>
    </DashboardSkeletonFrame>
  );
}

export function DashboardEmptyStateSkeleton({ label = "Memeriksa data…" }: { label?: string }) {
  return (
    <DashboardSkeletonFrame label={label} showHeader={false}>
      <div style={{ display: "grid", gap: 12, minHeight: 220, alignContent: "center", justifyItems: "center" }}>
        <div className="skeleton" style={{ width: 200, maxWidth: "100%", height: 24, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 300, maxWidth: "100%", height: 16, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 120, height: 32, borderRadius: 6 }} />
      </div>
    </DashboardSkeletonFrame>
  );
}

export function DashboardReportsSkeleton({ label = "Memuat laporan…" }: { label?: string }) {
  return (
    <DashboardSkeletonFrame label={label} actionWidth={140}>
      <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 6, marginBottom: 16 }} />
      <MetricCardsSkeleton count={4} />
      <div className="toolbar" style={{ marginBottom: 16 }}>
        <div className="skeleton" style={{ width: 180, height: 36, borderRadius: 6 }} />
        <div className="skeleton" style={{ width: 200, height: 16, borderRadius: 4, marginLeft: "auto" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))", gap: 16 }}>
        {[0, 1].map((index) => (
          <div key={index} className="card" style={{ padding: 24, height: 300, display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="skeleton" style={{ width: "40%", height: 16, borderRadius: 3 }} />
            <div className="skeleton" style={{ width: "100%", flex: 1, borderRadius: 4 }} />
          </div>
        ))}
      </div>
    </DashboardSkeletonFrame>
  );
}
