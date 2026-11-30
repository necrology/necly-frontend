import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  DASHBOARD_SKELETON_ROWS,
  DashboardCardGridSkeleton,
  DashboardReportsSkeleton,
  DashboardTableSkeleton,
} from "./dashboard-skeleton";

describe("skeleton dashboard bersama", () => {
  it("merender jumlah baris dan kolom sesuai konten akhir", () => {
    const { container } = render(<DashboardTableSkeleton rows={4} columns={6} />);

    const headerCells = container.querySelectorAll("thead th");
    const bodyRows = container.querySelectorAll("tbody tr");
    const cellsPerRow = bodyRows[0]?.querySelectorAll("td").length ?? 0;

    expect(headerCells).toHaveLength(6);
    expect(bodyRows).toHaveLength(4);
    expect(cellsPerRow).toBe(6);
  });

  it("memakai jumlah baris default yang sama untuk semua halaman", () => {
    const { container } = render(<DashboardTableSkeleton columns={5} />);

    expect(container.querySelectorAll("tbody tr")).toHaveLength(DASHBOARD_SKELETON_ROWS);
  });

  it("hanya mengekspos satu status loading ke pembaca layar", () => {
    const { container } = render(<DashboardTableSkeleton columns={5} label="Memuat pesanan…" />);

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Memuat pesanan…");

    // Visual skeleton tidak boleh dibacakan ulang oleh screen reader.
    const visual = container.querySelector(".animate-pulse");
    expect(visual).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("membungkus tabel dengan area gulir agar tidak overflow di mobile", () => {
    const { container } = render(<DashboardTableSkeleton columns={9} />);

    const scrollWrapper = container.querySelector(".table-scroll");
    expect(scrollWrapper).not.toBeNull();
    expect(scrollWrapper?.querySelector("table")).not.toBeNull();
    // Skeleton berada di dalam panel tabel, bukan elemen selebar layar penuh.
    expect(scrollWrapper?.closest(".dashboard-page")).not.toBeNull();
  });

  it("menampilkan metric card dan banner demo hanya bila diminta", () => {
    const withoutExtras = render(<DashboardTableSkeleton columns={5} />);
    expect(withoutExtras.container.querySelectorAll(".metric-grid")).toHaveLength(0);
    withoutExtras.unmount();

    const withExtras = render(
      <DashboardTableSkeleton columns={5} hasMetricCards metricCardCount={3} showDemoBanner showNotice />,
    );
    expect(withExtras.container.querySelectorAll(".metric-grid")).toHaveLength(1);
    expect(withExtras.container.querySelectorAll(".metric-grid .card")).toHaveLength(3);
  });

  it("menyediakan skeleton grid kartu dan laporan dengan status loading", () => {
    const grid = render(<DashboardCardGridSkeleton count={3} label="Memuat katalog…" />);
    expect(grid.container.querySelectorAll(".card")).toHaveLength(3);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat katalog…");
    grid.unmount();

    const reports = render(<DashboardReportsSkeleton />);
    expect(reports.container.querySelectorAll(".card").length).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
  });
});
