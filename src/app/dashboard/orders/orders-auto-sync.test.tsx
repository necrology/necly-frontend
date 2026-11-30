import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("./[orderId]/admin-order-detail", () => ({
  AdminOrderDetail: ({ orderId }: { orderId: string }) => (
    <p>Detail pesanan {orderId}</p>
  ),
}));

import OrdersAdminPage from "./page";

function order(status: string) {
  return {
    id: "0192f0b0-0000-0000-0000-000000000001",
    number: "ORD-W8-1",
    status,
    subtotal: 186000,
    discount: 0,
    total: 186000,
    currency: "IDR",
    payment_due_at: "2026-10-18T10:15:00Z",
    created_at: "2026-10-18T10:00:00Z",
    updated_at: "2026-10-18T10:00:00Z",
    customer: { id: "cust-1", name: "Customer 1", email: "customer1@example.test" },
    items: [{
      id: "item-1",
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

function response(status: string) {
  return { orders: [order(status)], page: 1, per_page: 50, total: 1 };
}

async function rowStatus() {
  const row = await screen.findByText("ORD-W8-1");
  return row.closest("tr")?.textContent ?? "";
}

describe("daftar pesanan admin — auto-sync tanpa reload manual", () => {
  beforeEach(() => {
    listOrdersMock.mockReset();
    bootstrapAuthMock.mockReset();
    bootstrapAuthMock.mockResolvedValue({ id: "admin-1", role: "admin" });
  });

  it("memuat ulang daftar setelah modal detail ditutup sehingga status terbaru terlihat", async () => {
    listOrdersMock.mockResolvedValueOnce(response("paid"));

    render(<OrdersAdminPage />);

    await waitFor(async () => expect(await rowStatus()).toContain("Dibayar"));

    // Status berubah di server (mis. pengiriman akun disetujui dari modal detail).
    listOrdersMock.mockResolvedValueOnce(response("processing"));

    fireEvent.click(screen.getByRole("button", { name: "Lihat ORD-W8-1" }));
    await screen.findByText(/Detail pesanan/);
    fireEvent.click(screen.getByRole("button", { name: "Tutup dialog" }));

    await waitFor(async () => expect(await rowStatus()).toContain("Diproses"));
    expect(listOrdersMock).toHaveBeenCalledTimes(2);
  });

  it("menyegarkan daftar saat tab kembali aktif", async () => {
    listOrdersMock.mockResolvedValueOnce(response("paid"));

    render(<OrdersAdminPage />);
    await waitFor(async () => expect(await rowStatus()).toContain("Dibayar"));

    listOrdersMock.mockResolvedValueOnce(response("completed"));

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(async () => expect(await rowStatus()).toContain("Selesai"));
    expect(listOrdersMock).toHaveBeenCalledTimes(2);
  });
});
