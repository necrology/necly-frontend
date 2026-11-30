import type { ApiAccountAccessResponse, ApiOrder } from "./api";

/**
 * Status pengiriman akses akun yang ditampilkan ke pembeli. Nilainya dihitung
 * dari status pesanan + data `GET /orders/:id/account-access`, bukan dari
 * asumsi bahwa auto-deliver sudah aktif.
 *
 * - `unavailable`: pesanan belum dibayar atau sudah batal/refund.
 * - `preparing`: pesanan sudah dibayar tetapi akun/kode belum terkirim
 *   (termasuk saat backend auto-deliver belum aktif — tidak boleh error).
 * - `sent`: email berisi akses + kode otomatis sudah dikirim.
 * - `ready`: data akun sudah bisa dilihat di halaman pesanan, kode otomatis
 *   belum/tidak dipakai sehingga pembeli bisa memakai fallback kirim email.
 */
export type AccessDeliveryStatus = "preparing" | "sent" | "ready" | "unavailable";

const paidOrderStatuses = new Set([
  "paid",
  "fulfilling",
  "processing",
  "shipped",
  "delivered",
  "completed",
]);

const failedOrderStatuses = new Set(["cancelled", "canceled", "expired", "refunded"]);

const orderStatusAllowAccess = ["processing", "shipped", "delivered", "completed"];

export function orderIsPaid(status: string): boolean {
  return paidOrderStatuses.has(status);
}

export function orderIsFailed(status: string): boolean {
  return failedOrderStatuses.has(status);
}

/** Pesanan yang sudah berhak punya data akses akun, sehingga endpoint boleh dipanggil. */
export function orderHasAccountAccess(status: string): boolean {
  return orderStatusAllowAccess.includes(status);
}

export function accessDeliveryStatus(
  order: Pick<ApiOrder, "status">,
  access: ApiAccountAccessResponse | null,
): AccessDeliveryStatus {
  if (failedOrderStatuses.has(order.status) || !paidOrderStatuses.has(order.status)) {
    return "unavailable";
  }
  // Backend lama belum mengirim detail kode; selama akun sudah dialokasikan
  // pembeli tetap bisa melihat aksesnya di halaman pesanan.
  if (!access || access.items.length === 0) {
    return "preparing";
  }
  const hasSentCode = access.items.some(
    (item) => item.access_code_status === "valid" || item.access_code_status === "expired",
  );
  if (hasSentCode) {
    return "sent";
  }
  if (access.items.every((item) => item.access_code_status === "unavailable")) {
    return "preparing";
  }
  return "ready";
}

export type AccessDeliveryCopy = {
  label: string;
  description: string;
  tone: "status-success" | "status-warning" | "status-info";
  /** Pembeli hanya boleh meminta kirim ulang bila aksesnya sudah pernah dikirim. */
  canResendEmail: boolean;
};

const copyByStatus: Record<AccessDeliveryStatus, AccessDeliveryCopy> = {
  preparing: {
    label: "Akses akun sedang disiapkan",
    description: "Tim kami sedang memproses pengiriman akun ke email Anda. Mohon tunggu sebentar.",
    tone: "status-warning",
    canResendEmail: false,
  },
  sent: {
    label: "Akses terkirim ke email",
    description:
      "Email berisi detail akses akun telah dikirim ke email pembeli terverifikasi. Periksa kotak masuk (dan spam).",
    tone: "status-success",
    canResendEmail: true,
  },
  ready: {
    label: "Akses siap — lihat di halaman pesanan",
    description:
      "Detail akses akun tersedia di halaman detail pesanan. Anda juga bisa meminta kirim ulang email jika diperlukan.",
    tone: "status-success",
    canResendEmail: true,
  },
  unavailable: {
    label: "Pengiriman belum tersedia",
    description: "Akses akun akan dikirim setelah pembayaran dikonfirmasi dan pesanan disetujui.",
    tone: "status-info",
    canResendEmail: false,
  },
};

export function accessDeliveryCopy(status: AccessDeliveryStatus): AccessDeliveryCopy {
  return copyByStatus[status];
}

export const RESEND_ACCESS_SUCCESS = "Email akses akun telah dikirim ulang ke email pembeli terverifikasi.";
export const RESEND_ACCESS_FAILURE = "Gagal mengirim ulang email akses. Silakan coba lagi atau hubungi dukungan.";
