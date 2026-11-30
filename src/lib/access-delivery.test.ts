import { describe, expect, it } from "vitest";
import type { ApiAccountAccessResponse } from "./api";
import {
  accessDeliveryCopy,
  accessDeliveryStatus,
  orderHasAccountAccess,
  orderIsFailed,
  orderIsPaid,
} from "./access-delivery";

function access(overrides: Partial<ApiAccountAccessResponse> = {}): ApiAccountAccessResponse {
  return {
    otp_inbox_ready: true,
    items: [
      {
        order_item_id: "item-1",
        product_name: "Netflix Premium",
        duration_name: "1 Bulan",
        account_label: "Akun keluarga",
        account_email: "family@example.test",
        access_code_status: "valid",
      },
    ],
    ...overrides,
  };
}

describe("status pengiriman akses akun", () => {
  it("menampilkan 'sedang disiapkan' saat pesanan sudah dibayar tetapi akses belum tersedia", () => {
    expect(accessDeliveryStatus({ status: "processing" }, null)).toBe("preparing");
    expect(accessDeliveryCopy("preparing").label).toBe("Akses akun sedang disiapkan");
    expect(accessDeliveryCopy("preparing").canResendEmail).toBe(false);
  });

  it("tidak error saat backend auto-deliver belum aktif (daftar akses kosong)", () => {
    expect(accessDeliveryStatus({ status: "paid" }, { items: [], otp_inbox_ready: true })).toBe("preparing");
    expect(accessDeliveryStatus({ status: "processing" }, { items: [], otp_inbox_ready: false })).toBe("preparing");
  });

  it("menampilkan 'terkirim ke email' saat kode akses otomatis sudah dikirim", () => {
    expect(accessDeliveryStatus({ status: "processing" }, access())).toBe("sent");
    expect(accessDeliveryCopy("sent").label).toBe("Akses terkirim ke email");
    expect(accessDeliveryCopy("sent").canResendEmail).toBe(true);
  });

  it("tetap 'terkirim' bila kode otomatis sudah kedaluwarsa", () => {
    const expired = access({
      items: [{ ...access().items[0], access_code_status: "expired" }],
    });
    expect(accessDeliveryStatus({ status: "delivered" }, expired)).toBe("sent");
  });

  it("menampilkan 'akses siap' saat akun ada tetapi kode otomatis tidak dipakai", () => {
    const withoutCode = access({
      items: [{ ...access().items[0], access_code_status: undefined }],
    });
    expect(accessDeliveryStatus({ status: "delivered" }, withoutCode)).toBe("ready");
    expect(accessDeliveryCopy("ready").label).toBe("Akses siap — lihat di halaman pesanan");
    expect(accessDeliveryCopy("ready").canResendEmail).toBe(true);
  });

  it("menampilkan 'belum tersedia' untuk pesanan yang belum dibayar atau sudah batal", () => {
    expect(accessDeliveryStatus({ status: "pending_payment" }, null)).toBe("unavailable");
    expect(accessDeliveryStatus({ status: "cancelled" }, null)).toBe("unavailable");
    expect(accessDeliveryStatus({ status: "refunded" }, access())).toBe("unavailable");
    expect(accessDeliveryCopy("unavailable").canResendEmail).toBe(false);
  });

  it("memetakan status pesanan untuk gating endpoint akses", () => {
    expect(orderHasAccountAccess("processing")).toBe(true);
    expect(orderHasAccountAccess("delivered")).toBe(true);
    expect(orderHasAccountAccess("pending_payment")).toBe(false);
    expect(orderHasAccountAccess("paid")).toBe(false);
    expect(orderIsPaid("processing")).toBe(true);
    expect(orderIsFailed("refunded")).toBe(true);
  });
});
