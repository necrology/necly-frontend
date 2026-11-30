import React from "react";

/**
 * Shared skeleton components for dashboard pages.
 * All skeletons use `animate-pulse` for the loading animation.
 * They match the exact layout dimensions of the real content to prevent layout shift.
 */

interface DashboardTableSkeletonProps {
  rows?: number;
  columns?: number;
  showToolbar?: boolean;
  hasMetricCards?: boolean;
  metricCardCount?: number;
}

export function DashboardTableSkeleton({
  rows = 5,
  columns = 5,
  showToolbar = true,
  hasMetricCards = false,
  metricCardCount = 4,
}: DashboardTableSkeletonProps) {
  return (
    <div className="dashboard-page animate-pulse" aria-hidden="true">
      {/* Page Header Skeleton */}
      <div style={{ marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div className="skeleton" style={{ width: 220, height: 28, marginBottom: 8, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: 340, height: 16, borderRadius: 4 }} />
        </div>
        <div className="skeleton" style={{ width: 110, height: 32, borderRadius: 6, flexShrink: 0 }} />
      </div>

      {/* Demo Banner Skeleton (optional) */}
      <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 6, marginBottom: 16 }} />

      {/* Metric Cards Skeleton */}
      {hasMetricCards && (
        <div
          className="metric-grid"
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 24 }}
        >
          {Array.from({ length: metricCardCount }).map((_, i) => (
            <div key={i} className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="skeleton" style={{ width: "60%", height: 14, borderRadius: 3 }} />
              <div className="skeleton" style={{ width: "100%", height: 28, borderRadius: 4 }} />
              <div className="skeleton" style={{ width: "80%", height: 12, borderRadius: 3 }} />
            </div>
          ))}
        </div>
      )}

      {/* Toolbar Skeleton */}
      {showToolbar && (
        <div className="toolbar" style={{ display: "flex", gap: 12, marginBottom: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div className="skeleton" style={{ flex: "1 1 280px", maxWidth: 320, height: 36, borderRadius: 6 }} />
          <div className="skeleton" style={{ width: 140, height: 36, borderRadius: 6 }} />
          <div className="skeleton" style={{ width: 140, height: 36, borderRadius: 6 }} />
          <div className="skeleton" style={{ width: 80, height: 20, borderRadius: 4, marginLeft: "auto" }} />
        </div>
      )}

      {/* Table Panel Skeleton */}
      <section className="card table-panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="table-scroll" style={{ overflowX: "auto" }}>
          <table className="data-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: 600 }}>
            <thead>
              <tr>
                {Array.from({ length: columns }).map((_, i) => (
                  <th key={i} style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" }}>
                    <div className="skeleton" style={{ width: `${60 + ((i * 17) % 40)}%`, height: 14, borderRadius: 3 }} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }).map((_, rowIndex) => (
                <tr key={rowIndex}>
                  {Array.from({ length: columns }).map((_, colIndex) => (
                    <td key={colIndex} style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)" }}>
                      <div
                        className="skeleton"
                        style={{
                          width: colIndex === 0 ? "85%" : colIndex === 1 ? "65%" : "50%",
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
    </div>
  );
}

export function DashboardCardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="dashboard-page animate-pulse" aria-hidden="true">
      <div style={{ marginBottom: 24 }}>
        <div className="skeleton" style={{ width: 220, height: 28, marginBottom: 8, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 340, height: 16, borderRadius: 4 }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 16 }}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="card" style={{ padding: 20, height: 120, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div className="skeleton" style={{ width: "50%", height: 14, borderRadius: 3 }} />
            <div className="skeleton" style={{ width: "80%", height: 24, borderRadius: 4 }} />
            <div className="skeleton" style={{ width: "40%", height: 12, borderRadius: 3 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardDetailSkeleton() {
  return (
    <div className="dashboard-page animate-pulse" aria-hidden="true" style={{ display: "grid", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div className="skeleton" style={{ width: 180, height: 24, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 90, height: 32, borderRadius: 6 }} />
      </div>
      <div className="card" style={{ padding: 24, display: "grid", gap: 16 }}>
        <div className="skeleton" style={{ width: "40%", height: 20, borderRadius: 4 }} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 4 }} />
        </div>
        <div className="skeleton" style={{ width: "100%", height: 80, borderRadius: 4 }} />
      </div>
    </div>
  );
}

export function DashboardEmptyStateSkeleton() {
  return (
    <div className="dashboard-page animate-pulse" aria-hidden="true" style={{ display: "grid", gap: 20, minHeight: "50vh", alignContent: "center" }}>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <div className="skeleton" style={{ width: 200, height: 24, borderRadius: 4 }} />
      </div>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <div className="skeleton" style={{ width: 300, height: 16, borderRadius: 4 }} />
      </div>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <div className="skeleton" style={{ width: 120, height: 32, borderRadius: 6 }} />
      </div>
    </div>
  );
}

export function DashboardReportsSkeleton() {
  return (
    <div className="dashboard-page animate-pulse" aria-hidden="true" style={{ display: "grid", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div className="skeleton" style={{ width: 220, height: 28, marginBottom: 8, borderRadius: 4 }} />
          <div className="skeleton" style={{ width: 340, height: 16, borderRadius: 4 }} />
        </div>
        <div className="skeleton" style={{ width: 140, height: 32, borderRadius: 6 }} />
      </div>
      <div className="skeleton" style={{ width: "100%", height: 40, borderRadius: 6, marginBottom: 16 }} />
      <div
        className="metric-grid"
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 24 }}
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="skeleton" style={{ width: "60%", height: 14, borderRadius: 3 }} />
            <div className="skeleton" style={{ width: "100%", height: 28, borderRadius: 4 }} />
            <div className="skeleton" style={{ width: "80%", height: 12, borderRadius: 3 }} />
          </div>
        ))}
      </div>
      <div className="toolbar" style={{ display: "flex", gap: 12, marginBottom: 16, alignItems: "center", flexWrap: "wrap" }}>
        <div className="skeleton" style={{ width: 180, height: 36, borderRadius: 6 }} />
        <div className="skeleton" style={{ width: 180, height: 36, borderRadius: 6 }} />
        <div className="skeleton" style={{ width: 200, height: 20, borderRadius: 4, marginLeft: "auto" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div className="card" style={{ padding: 24, height: 300 }}>
          <div className="skeleton" style={{ width: "40%", height: 16, marginBottom: 16, borderRadius: 3 }} />
          <div className="skeleton" style={{ width: "100%", height: "100%", borderRadius: 4 }} />
        </div>
        <div className="card" style={{ padding: 24, height: 300 }}>
          <div className="skeleton" style={{ width: "40%", height: 16, marginBottom: 16, borderRadius: 3 }} />
          <div className="skeleton" style={{ width: "100%", height: "100%", borderRadius: 4 }} />
        </div>
      </div>
    </div>
  );
}
