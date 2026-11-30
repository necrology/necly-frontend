"use client";

import { Check, Clock3, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck, TriangleAlert, Truck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { OrderNumberCopy } from "@/components/order-number-copy";
import { formatIDR } from "@/lib/money";
import { bootstrapAuth, checkoutApi, accountOtpApi, DEMO_MODE, type ApiOrder, type ApiAccountAccessResponse } from "@/lib/api";

interface PaymentClientProps {
  orderId: string;
}

const paidStatuses = new Set(["paid", "fulfilling", "processing", "shipped", "delivered", "completed"]);
const failedStatuses = new Set(["cancelled", "canceled", "expired", "refunded"]);

type DeliveryStatus = "preparing" | "sent" | "ready" | "unavailable";

function computeDeliveryStatus(order: ApiOrder, access: ApiAccountAccessResponse | null): DeliveryStatus {
  // Jika pesanan belum dibayar/batal, pengiriman belum dimulai
  if (!paidStatuses.has(order.status) || failedStatuses.has(order.status)) {
    return "unavailable";
  }
  // Jika belum ada data akses, pengiriman masih disiapkan
  if (!access || access.items.length === 0) {
    return "preparing";
  }
  // Jika ada item dengan kode valid/kedaluwarsa, berarti email sudah terkirim
  const hasSentAccess = access.items.some(
    (item) => item.access_code_status === "valid" || item.access_code_status === "expired",
  );
  if (hasSentAccess) {
    return "sent";
  }
  // Jika status unavailable tapi order sudah paid/processing, pengiriman sedang disiapkan
  if (access.items.some((item) => item.access_code_status === "unavailable")) {
    return "preparing";
  }
  // Default: siap dilihat
  return "ready";
}

function deliveryStatusLabel(status: DeliveryStatus): { label: string; description: string; icon: React.ReactNode; tone: string } {
  switch (status) {
    case "preparing":
      return {
        label: "Akses akun sedang disiapkan",
        description: "Tim kami sedang memproses pengiriman akun ke email Anda. Mohon tunggu sebentar.",
        icon: <LoaderCircle className="commerce-spin" size={28} style={{ color: "var(--brand)" }} />,
        tone: "status-warning",
      };
    case "sent":
      return {
        label: "Akses terkirim ke email",
        description: "Email berisi detail akses akun telah dikirim ke email pembeli terverifikasi. Periksa kotak masuk (dan spam).",
        icon: <Truck size={28} style={{ color: "var(--success)" }} />,
        tone: "status-success",
      };
    case "ready":
      return {
        label: "Akses siap — lihat di halaman pesanan",
        description: "Detail akses akun tersedia di halaman detail pesanan. Anda juga bisa meminta kirim ulang email jika diperlukan.",
        icon: <Check size={28} style={{ color: "var(--success)" }} />,
        tone: "status-success",
      };
    case "unavailable":
    default:
      return {
        label: "Pengiriman belum tersedia",
        description: "Akses akun akan dikirim setelah pembayaran dikonfirmasi dan pesanan disetujui.",
        icon: <Clock3 size={28} style={{ color: "var(--muted)" }} />,
        tone: "status-info",
      };
  }
}

export function PaymentClient({ orderId }: PaymentClientProps) {
  const [demoCompleted, setDemoCompleted] = useState(false);
  const [loading, setLoading] = useState(!DEMO_MODE);
  const [order, setOrder] = useState<ApiOrder | null>(null);
  const [access, setAccess] = useState<ApiAccountAccessResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState("");
  const [resendError, setResendError] = useState("");

  const loadOrder = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const user = await bootstrapAuth();
      if (!user) {
        setError("Sesi Anda sudah berakhir. Masuk kembali untuk memeriksa pembayaran.");
        return;
      }
      const orderData = await checkoutApi.getOrder(orderId);
      setOrder(orderData);

      // Ambil status akses akun jika pesanan sudah berhak
      if (["processing", "shipped", "delivered", "completed"].includes(orderData.status)) {
        try {
          const accessData = await accountOtpApi.listAccess(orderId);
          setAccess(accessData);
        } catch {
          setAccess(null);
        }
      } else {
        setAccess(null);
      }
    } catch {
      setError("Gagal memuat status pembayaran. Silakan coba lagi.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (DEMO_MODE) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadOrder();
    });
    return () => { cancelled = true; };
  }, [loadOrder]);

  useEffect(() => {
    if (DEMO_MODE || order?.status !== "pending_payment") return;
    const timer = window.setTimeout(() => void loadOrder(), 5000);
    return () => window.clearTimeout(timer);
  }, [loadOrder, order?.status]);

  const handleResend = async () => {
    if (!order || resending) return;
    setResending(true);
    setResendNotice("");
    setResendError("");
    try {
      // Endpoint resend email akses akun (backend WIP: POST /orders/:id/resend-access)
      await fetch(`${process.env.NEXT_PUBLIC_API_URL}/orders/${encodeURIComponent(order.id)}/resend-access`, {
        method: "POST",
        credentials: "include",
      });
      setResendNotice("Email akses akun telah dikirim ulang ke email pembeli terverifikasi.");
      // Refresh status akses
      try {
        const accessData = await accountOtpApi.listAccess(order.id);
        setAccess(accessData);
      } catch {
        // biarkan
      }
    } catch {
      setResendError("Gagal mengirim ulang email. Silakan coba lagi atau hubungi dukungan.");
    } finally {
      setResending(false);
    }
  };

  const deliveryStatus = order ? computeDeliveryStatus(order, access) : "unavailable";
  const deliveryInfo = deliveryStatusLabel(deliveryStatus);
  const canResend = ["sent", "ready"].includes(deliveryStatus);

  if (DEMO_MODE) {
    if (demoCompleted) {
      return (
        <div className="card payment-card success-state">
          <span className="success-mark"><Check size={25} /></span>
          <span className="badge status-success">Simulasi selesai</span>
          <h1 className="h2" style={{ fontSize: 28 }}>Pembayaran demo berhasil</h1>
          <p className="muted" style={{ maxWidth: 470, margin: 0 }}>Tidak ada dana yang diproses pada mode demo. Semua pesanan Anda tersedia di <Link className="payment-orders-link" href="/orders">Pesanan saya</Link>.</p>
        </div>
      );
    }

    return (
      <div className="card payment-card">
        <div className="demo-banner"><ShieldCheck size={16} /><span><strong>Pembayaran sandbox.</strong> Jangan memasukkan detail pembayaran nyata.</span></div>
        <div className="summary-lines"><div className="summary-line"><span>Referensi pesanan</span><strong>{orderId}</strong></div><div className="summary-line summary-total"><span>Jumlah demo</span><span className="tabular">{formatIDR(604_750)}</span></div></div>
        <button className="button button-primary" style={{ width: "100%", marginTop: 22 }} type="button" onClick={() => setDemoCompleted(true)}>Simulasikan persetujuan</button>
        <p className="muted" style={{ textAlign: "center", margin: "12px 0 0", fontSize: 9 }}>Tidak ada efek keuangan.</p>
      </div>
    );
  }

  if (loading && !order) {
    return <div className="card payment-card success-state"><LoaderCircle className="commerce-spin" size={28} /><h2 className="h3">Memeriksa status pembayaran…</h2></div>;
  }

  if (error && !order) {
    return (
      <div className="card payment-card success-state" style={{ borderColor: "var(--danger)" }}>
        <TriangleAlert size={28} color="var(--danger)" />
        <h1 className="h2" style={{ fontSize: 28 }}>Status pembayaran tidak dapat dimuat</h1>
        <p className="muted" style={{ maxWidth: 470, margin: 0 }}>{error}</p>
        <button className="button button-primary" type="button" onClick={() => void loadOrder()}>Coba lagi</button>
      </div>
    );
  }

  if (!order) return null;

  if (paidStatuses.has(order.status)) {
    return (
      <div className="card payment-card success-state">
        <span className="success-mark"><Check size={25} /></span>
        <span className="badge status-success">Pembayaran dikonfirmasi</span>
        <h1 className="h2" style={{ fontSize: 28 }}>Pembayaran berhasil</h1>
        <p className="muted" style={{ maxWidth: 470, margin: 0 }}>Pesanan {order.number} sudah tercatat dan akan diproses. Semua pesanan Anda tersedia di <Link className="payment-orders-link" href="/orders">Pesanan saya</Link>.</p>

        <section className="delivery-status-card" style={{ marginTop: 24, padding: 20, borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <div style={{ flexShrink: 0 }}>{deliveryInfo.icon}</div>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <span className={`badge ${deliveryInfo.tone}`}>{deliveryInfo.label}</span>
              </div>
              <p className="muted small" style={{ margin: 0 }}>{deliveryInfo.description}</p>
            </div>
          </div>
          {canResend && (
            <div style={{ marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                className="button button-secondary button-sm"
                type="button"
                onClick={handleResend}
                disabled={resending}
              >
                {resending ? <LoaderCircle className="commerce-spin" size={14} /> : <>Kirim email <RefreshCw size={14} /></>}
              </button>
              <Link className="button button-primary button-sm" href={`/orders/${encodeURIComponent(order.id)}`}>
                Lihat detail pesanan
              </Link>
            </div>
          )}
          {resendNotice && <p className="notice success" role="status" style={{ marginTop: 12 }}>{resendNotice}</p>}
          {resendError && <p className="notice" role="alert" style={{ marginTop: 12, color: "var(--danger)" }}>{resendError}</p>}
        </section>
      </div>
    );
  }

  if (failedStatuses.has(order.status)) {
    return (
      <div className="card payment-card success-state" style={{ borderColor: "var(--danger)" }}>
        <TriangleAlert size={28} color="var(--danger)" />
        <span className="badge" style={{ background: "var(--danger-bg)", color: "var(--danger)" }}>Pembayaran {order.status}</span>
        <h1 className="h2" style={{ fontSize: 28 }}>Pembayaran tidak dapat dilanjutkan</h1>
        <p className="muted" style={{ maxWidth: 470, margin: 0 }}>Silakan buat pesanan baru atau hubungi tim dukungan jika dana sempat terpotong.</p>
        <Link className="button button-primary" href="/checkout">Kembali ke checkout</Link>
        <Link className="payment-orders-link" href="/orders">Pesanan saya</Link>
      </div>
    );
  }

  const checkoutURL = order.payments?.find((payment) => payment.status === "pending")?.checkout_url
    ?? order.payments?.at(-1)?.checkout_url;

  return (
    <div className="card payment-card">
      <div className="demo-banner"><ShieldCheck size={16} /><span><strong>Xendit Test Mode.</strong> Transaksi ini menggunakan lingkungan development dan tidak memindahkan uang sungguhan.</span></div>
      <div className="summary-lines">
        <div className="summary-line payment-order-number"><span>Nomor pesanan</span><OrderNumberCopy number={order.number} /></div>
        <div className="summary-line summary-total"><span>Total pembayaran</span><span className="tabular">{formatIDR(order.total)}</span></div>
      </div>
      <div className="success-state" style={{ paddingTop: 24 }}>
        <Clock3 size={28} />
        <h2 className="h3">Menunggu pembayaran</h2>
        <p className="muted" style={{ maxWidth: 470, margin: 0 }}>Selesaikan pembayaran di Hosted Checkout Xendit. Status halaman ini diperbarui otomatis setelah webhook diterima.</p>
      </div>
      {checkoutURL && <a className="button button-primary" style={{ width: "100%", marginTop: 22 }} href={checkoutURL} rel="noreferrer">Lanjutkan ke Xendit <ExternalLink size={15} /></a>}
      <button className="button" style={{ width: "100%", marginTop: 10 }} type="button" disabled={loading} onClick={() => void loadOrder()}>{loading ? "Memeriksa…" : "Periksa status sekarang"}</button>
      <Link className="payment-orders-link payment-orders-standalone" href="/orders">Lihat semua pesanan saya</Link>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}