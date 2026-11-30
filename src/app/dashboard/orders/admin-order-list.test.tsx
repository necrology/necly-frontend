import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openSearchableOptions } from "@/test/searchable-select";

const { listOrdersMock, bootstrapAuthMock } = vi.hoisted(() => ({
  listOrdersMock: vi.fn(),
  bootstrapAuthMock: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    DEMO_MODE: false,
    bootstrapAuth: bootstrapAuthMock,
    adminApi: { ...actual.adminApi, listOrders: listOrdersMock },
  };
});

import OrdersAdminPage from "./page";
import { ORDER_STATUS_OPTIONS } from "@/lib/order-status";

const BACKEND_STATUSES = [
  "pending_payment",
  "paid",
  "fulfilling",
  "processing",
  "shipped",
  "delivered",
  "completed",
  "cancelled",
  "expired",
  "refunded",
] as const;

function order(status: string, index: number) {
  return {
    id: `0192f0b0-0000-0000-0000-${String(index).padStart(12, "0")}`,
    number: `ORD-W8-${index}`,
    status,
    subtotal: 186000,
    discount: 0,
    total: 186000,
    currency: "IDR",
    payment_due_at: "2026-10-18T10:15:00Z",
    created_at: "2026-10-18T10:00:00Z",
    updated_at: "2026-10-18T10:00:00Z",
    customer: { id: `cust-${index}`, name: `Customer ${index}`, email: `customer${index}@example.test` },
    items: [{
      id: `item-${index}`,
      product_price_id: "0192f0a4-0000-0000-0000-000000000001",
      product_name: "Netflix Premium",
      duration_name: "1 Bulan",
      unit_price: 186000,
      quantity: 1,
      device_count: 1,
      line_total: 186000,
    }],
  };
}

describe("daftar pesanan admin — seluruh status backend", () => {
  beforeEach(() => {
    listOrdersMock.mockReset();
    bootstrapAuthMock.mockReset();
    bootstrapAuthMock.mockResolvedValue({ id: "admin-1", role: "admin" });
    listOrdersMock.mockResolvedValue({
      orders: BACKEND_STATUSES.map(order),
      page: 1,
      per_page: 50,
      total: BACKEND_STATUSES.length,
    });
  });

  it("menampilkan 10 pesanan tanpa label Status lainnya dan menyediakan semua filter", async () => {
    render(<OrdersAdminPage />);

    await waitFor(() => expect(screen.getByText("ORD-W8-0")).toBeInTheDocument());
    expect(screen.queryByText("Status lainnya")).not.toBeInTheDocument();

    const filter = openSearchableOptions("Filter status pesanan");
    const optionLabels = within(filter).getAllByRole("option").map((option) => option.textContent);
    for (const label of ORDER_STATUS_OPTIONS) {
      expect(optionLabels).toContain(label);
    }
    expect(optionLabels).not.toContain("Aktif");
    expect(listOrdersMock).toHaveBeenCalledWith({ page: 1, per_page: 50 });
  });

  it("menampilkan skeleton selama memuat, bukan state kosong", async () => {
    let resolveOrders: ((value: unknown) => void) | undefined;
    listOrdersMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOrders = resolve;
        }),
    );

    render(<OrdersAdminPage />);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Memuat pesanan…");
    expect(status).toHaveAttribute("aria-busy", "true");
    // State kosong tidak boleh muncul sebelum pemuatan selesai.
    expect(screen.queryByText("Belum ada pesanan.")).not.toBeInTheDocument();

    resolveOrders?.({ orders: [], page: 1, per_page: 50, total: 0 });

    await waitFor(() => expect(screen.getByText("Belum ada pesanan.")).toBeInTheDocument());
    expect(screen.queryByRole("status", { name: /memuat/i })).not.toBeInTheDocument();
  });

  it("menampilkan state kosong hanya setelah data selesai dimuat", async () => {
    listOrdersMock.mockResolvedValue({ orders: [], page: 1, per_page: 50, total: 0 });

    render(<OrdersAdminPage />);

    await waitFor(() => expect(screen.getByText("Belum ada pesanan.")).toBeInTheDocument());
    expect(listOrdersMock).toHaveBeenCalledTimes(1);
  });
});
