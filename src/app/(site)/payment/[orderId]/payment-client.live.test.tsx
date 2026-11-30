import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOrderMock, listAccessMock, resendAccessEmailMock } = vi.hoisted(() => ({
  getOrderMock: vi.fn(),
  listAccessMock: vi.fn(),
  resendAccessEmailMock: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    DEMO_MODE: false,
    checkoutApi: { ...actual.checkoutApi, getOrder: getOrderMock },
    accountOtpApi: {
      ...actual.accountOtpApi,
      listAccess: listAccessMock,
      resendAccessEmail: resendAccessEmailMock,
    },
    bootstrapAuth: vi.fn().mockResolvedValue({ id: "usr-1" }),
  };
});

import { PaymentClient } from "./payment-client";

describe("halaman pembayaran (live)", () => {
  beforeEach(() => {
    getOrderMock.mockReset();
    listAccessMock.mockReset().mockResolvedValue({ items: [], otp_inbox_ready: true });
    resendAccessEmailMock.mockReset().mockResolvedValue(undefined);
  });

  it("menampilkan status pengiriman 'sedang disiapkan' saat pesanan dibayar tapi akses belum ada", async () => {
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "processing",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      items: [],
    });
    listAccessMock.mockResolvedValue({ items: [], otp_inbox_ready: true });

    render(<PaymentClient orderId="ord-1" />);

    await waitFor(() => expect(screen.getByText("Akses akun sedang disiapkan")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /Kirim email/ })).not.toBeInTheDocument();
  });

  it("menampilkan status 'terkirim ke email' dan tombol Kirim email sebagai fallback", async () => {
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "processing",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      items: [],
    });
    listAccessMock.mockResolvedValue({
      otp_inbox_ready: true,
      items: [{
        order_item_id: "item-1",
        product_name: "Netflix",
        duration_name: "1 Bulan",
        account_label: "A",
        account_email: "a@b.test",
        access_code_status: "valid",
      }],
    });

    render(<PaymentClient orderId="ord-1" />);

    await waitFor(() => expect(screen.getByText("Akses terkirim ke email")).toBeInTheDocument());
    const resendButton = screen.getByRole("button", { name: /Kirim email/ });
    fireEvent.click(resendButton);

    await waitFor(() => expect(resendAccessEmailMock).toHaveBeenCalledWith("ord-1"));
    expect(await screen.findByText("Email akses akun telah dikirim ulang ke email pembeli terverifikasi.")).toBeInTheDocument();
  });

  it("memuat status pesanan otomatis setelah kembali dari Xendit", async () => {
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "pending_payment",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      payment_due_at: "2026-09-07T10:00:00Z",
      items: [
        {
          id: "item-1",
          product_price_id: "price-1",
          product_name: "Netflix Premium",
          duration_name: "Monthly",
          unit_price: 186_000,
          quantity: 1,
        },
      ],
    });

    render(<PaymentClient orderId="ord-1" />);

    await waitFor(() => expect(getOrderMock).toHaveBeenCalledWith("ord-1"));
    await waitFor(() => expect(screen.getByText("Menunggu pembayaran")).toBeInTheDocument());
  });

  it("menyediakan nomor pesanan yang dapat disalin saat menunggu pembayaran", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "pending_payment",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      items: [],
    });

    render(<PaymentClient orderId="ord-1" />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Salin nomor pesanan NCL-260906-001" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Salin nomor pesanan NCL-260906-001" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("NCL-260906-001"));
    expect(screen.getByText(/Laporan Kendala/)).toBeInTheDocument();
  });

  it("menampilkan tautan Pesanan saya setelah pembayaran dikonfirmasi", async () => {
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "paid",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      payment_due_at: "2026-09-07T10:00:00Z",
      items: [],
    });

    render(<PaymentClient orderId="ord-1" />);

    await waitFor(() => expect(screen.getByText("Pembayaran berhasil")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Pesanan saya" })).toHaveAttribute("href", "/orders");
    // Tombol "Lihat pesanan" sengaja dihapus: tautan "Pesanan saya" di atasnya
    // sudah menuju halaman yang sama, jadi tombol itu hanya duplikat.
    expect(screen.queryByRole("link", { name: "Lihat pesanan" })).toBeNull();
  });

  it.each(["expired", "cancelled", "refunded"] as const)(
    "menawarkan tautan Pesanan saya saat pembayaran berstatus %s",
    async (status) => {
      getOrderMock.mockResolvedValue({
        id: "ord-1",
        number: "NCL-260906-001",
        status,
        subtotal: 500_000,
        discount: 0,
        total: 512_500,
        currency: "IDR",
        payment_due_at: "2026-09-07T10:00:00Z",
        items: [],
      });

      render(<PaymentClient orderId="ord-1" />);

      await waitFor(() =>
        expect(screen.getByText("Pembayaran tidak dapat dilanjutkan")).toBeInTheDocument(),
      );
      expect(screen.getByRole("link", { name: "Pesanan saya" })).toHaveAttribute(
        "href",
        "/orders",
      );
      expect(screen.getByRole("link", { name: "Kembali ke checkout" })).toHaveAttribute(
        "href",
        "/checkout",
      );
    },
  );

  it("menampilkan status 'akses siap' saat akun sudah dialokasikan tanpa kode otomatis aktif", async () => {
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "delivered",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      items: [],
    });
    listAccessMock.mockResolvedValue({
      otp_inbox_ready: false,
      items: [{
        order_item_id: "item-1",
        product_name: "Netflix",
        duration_name: "1 Bulan",
        account_label: "A",
        account_email: "a@b.test",
      }],
    });

    render(<PaymentClient orderId="ord-1" />);

    await waitFor(() =>
      expect(screen.getByText("Akses siap — lihat di halaman pesanan")).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /Kirim email/ })).toBeInTheDocument();
  });

  it("menampilkan umpan balik gagal saat endpoint kirim email menolak", async () => {
    getOrderMock.mockResolvedValue({
      id: "ord-1",
      number: "NCL-260906-001",
      status: "processing",
      subtotal: 500_000,
      discount: 0,
      total: 512_500,
      currency: "IDR",
      items: [],
    });
    listAccessMock.mockResolvedValue({
      otp_inbox_ready: true,
      items: [{
        order_item_id: "item-1",
        product_name: "Netflix",
        duration_name: "1 Bulan",
        account_label: "A",
        account_email: "a@b.test",
        access_code_status: "valid",
      }],
    });
    resendAccessEmailMock.mockRejectedValue(new Error("500"));

    render(<PaymentClient orderId="ord-1" />);

    fireEvent.click(await screen.findByRole("button", { name: /Kirim email/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Gagal mengirim ulang email akses. Silakan coba lagi atau hubungi dukungan.",
    );
    expect(screen.queryByText(/dikirim ulang ke email pembeli/)).not.toBeInTheDocument();
  });

  it("menampilkan error saat gagal mengambil pesanan", async () => {
    getOrderMock.mockRejectedValue(new Error("Not found"));
    render(<PaymentClient orderId="ord-404" />);

    await waitFor(() => expect(screen.getByText(/Gagal memuat status pembayaran/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Coba lagi/i }));
    await waitFor(() => expect(getOrderMock).toHaveBeenCalledTimes(2));
  });
});
