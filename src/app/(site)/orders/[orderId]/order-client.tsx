"use client";

import { Check, Circle, ClipboardCopy, CreditCard, ExternalLink, KeyRound, LoaderCircle, PackageCheck, RefreshCw, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ApiError, bootstrapAuth, checkoutApi, DEMO_MODE, accountOtpApi, type ApiAccountAccessResponse, type ApiOrder, type ApiOTPAccessCode } from "@/lib/api";
import { OrderNumberCopy } from "@/components/order-number-copy";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTimeID, formatIDR } from "@/lib/money";
import { getOrderSteps, normalizeOrderStatus, orderStatusLabel } from "@/lib/order-status";
import { cn } from "@/lib/utils";

interface OrderClientProps {
  orderId: string;
}

type LoadError = {
  kind: "not_found" | "unauthorized" | "generic";
  message: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCESS_CODE_COOLDOWN_MS = 5 * 60 * 1000;
const ACCESS_CODE_COOLDOWN_COPY = "Kode akses berlaku 5 menit. Gunakan kode dari email pengiriman sebelum meminta kirim ulang.";
const ACCESS_CODE_COOLDOWN_PREFIX = "necly-otp-code-cooldown:";

function currentTimestamp() {
  return Date.now();
}

function cooldownStorageKey(orderId: string, itemId: string) {
  return `${ACCESS_CODE_COOLDOWN_PREFIX}${orderId}:${itemId}`;
}

function readStoredCooldown(orderId: string, itemId: string) {
  if (typeof window === "undefined") return 0;
  const value = Number(window.localStorage.getItem(cooldownStorageKey(orderId, itemId)));
  if (!Number.isFinite(value) || value <= Date.now()) {
    window.localStorage.removeItem(cooldownStorageKey(orderId, itemId));
    return 0;
  }
  return value;
}

function storeCooldown(orderId: string, itemId: string, until: number) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(cooldownStorageKey(orderId, itemId), String(until));
}

function cooldownFrom(value: unknown) {
  if (typeof value !== "string") return 0;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function MailIcon() {
  return <span aria-hidden="true" className="order-access-mail-icon">@</span>;
}

const paymentStatusLabels: Record<string, string> = {
  pending: "Menunggu",
  paid: "Dibayar",
  expired: "Kedaluwarsa",
  cancelled: "Dibatalkan",
  failed: "Gagal",
  refunded: "Dikembalikan",
};

const DEMO_ORDER: ApiOrder = {
  id: "demo",
  number: "NCL-DEMO-260906",
  status: "paid",
  subtotal: 500_000,
  discount: 0,
  total: 500_000,
  currency: "IDR",
  payment_due_at: "2026-09-07T10:00:00Z",
  items: [
    {
      id: "item-1",
      product_price_id: "price-1",
      product_name: "Netflix Premium (Demo)",
      duration_name: "1 Bulan",
      unit_price: 186_000,
      quantity: 1,
      device_count: 1,
      line_total: 186_000,
    },
  ],
  created_at: "2026-09-06T10:00:00Z",
  updated_at: "2026-09-06T10:04:00Z",
};

function errorFromFailure(error: unknown): LoadError {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {
        kind: "unauthorized",
        message: "Sesi Anda sudah berakhir. Masuk kembali untuk melihat pesanan ini.",
      };
    }
    // Backend menyembunyikan pesanan milik pengguna lain sebagai 404. Jangan
    // membedakannya di UI supaya keberadaan pesanan tidak bocor.
    if (error.status === 404 || error.status === 403 || error.status === 400) {
      return { kind: "not_found", message: "Pesanan tidak ditemukan atau bukan milik akun Anda." };
    }
  }
  return { kind: "generic", message: "Gagal memuat detail pesanan. Silakan coba lagi." };
}

function OrderClientInner({ orderId }: OrderClientProps) {
  const [order, setOrder] = useState<ApiOrder | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);
  const [access, setAccess] = useState<ApiAccountAccessResponse | null>(null);
  // Plaintext hanya masuk state memori bila fallback resend mengembalikannya;
  // kode otomatis dari delivery tetap hanya ada di email pembeli.
  const [accessCodes, setAccessCodes] = useState<Record<string, ApiOTPAccessCode>>({});
  const [accessBusy, setAccessBusy] = useState("");
  const [accessError, setAccessError] = useState("");
  const [accessCooldowns, setAccessCooldowns] = useState<Record<string, number>>({});
  const [cooldownNow, setCooldownNow] = useState(() => Date.now());
  const [copiedCode, setCopiedCode] = useState("");
  const [resendingAccess, setResendingAccess] = useState(false);
  const [resendAccessNotice, setResendAccessNotice] = useState("");
  const [resendAccessError, setResendAccessError] = useState("");

  const loadOrder = useCallback(async () => {
    setLoading(true);
    setError(null);

    if (DEMO_MODE) {
      setOrder({ ...DEMO_ORDER, id: orderId, number: `NCL-DEMO-${orderId}` });
      setLoading(false);
      return;
    }

    try {
      // Id pesanan live adalah UUID. Menolak bentuk lain di klien mencegah
      // permintaan yang tidak valid berubah menjadi galat 500 dari database.
      if (!UUID.test(orderId)) {
        setOrder(null);
        setError({ kind: "not_found", message: "Pesanan tidak ditemukan atau bukan milik akun Anda." });
        return;
      }
      // Token akses hanya hidup di memori. Setelah reload atau kembali dari
      // halaman pembayaran, sesi dipulihkan dari refresh cookie sebelum
      // meminta pesanan agar halaman tidak salah menampilkan 401.
      const user = await bootstrapAuth();
      if (!user) {
        setOrder(null);
        setError({ kind: "unauthorized", message: "Masuk untuk melihat pesanan ini." });
        return;
      }
      const data = await checkoutApi.getOrder(orderId);
      setOrder(data);
      // Akses akun hanya ada setelah admin mengirim pesanan. Pesanan yang masih
      // menunggu pembayaran/approval tidak perlu memanggil endpoint ini.
      if (["processing", "shipped", "delivered", "completed"].includes(data.status)) {
        try {
          const nextAccess = await accountOtpApi.listAccess(orderId);
          setAccess(nextAccess);
          setAccessCooldowns((current) => {
            const next = { ...current };
            nextAccess.items.forEach((item) => {
              const serverUntil = cooldownFrom(item.code_cooldown_until);
              const storedUntil = readStoredCooldown(orderId, item.order_item_id);
              const until = Math.max(serverUntil, storedUntil);
              if (until > Date.now()) {
                next[item.order_item_id] = until;
                storeCooldown(orderId, item.order_item_id, until);
              }
            });
            return next;
          });
        } catch {
          setAccess(null);
        }
      } else {
        setAccess(null);
      }
    } catch (failure) {
      setOrder(null);
      setError(errorFromFailure(failure));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadOrder();
    });
    return () => { cancelled = true; };
  }, [loadOrder, reloadToken]);

  useEffect(() => {
    const hasActiveCooldown = Object.values(accessCooldowns).some((until) => until > cooldownNow);
    if (!hasActiveCooldown) return;
    const timer = window.setInterval(() => setCooldownNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [accessCooldowns, cooldownNow]);

  const setItemCooldown = (itemId: string, until: number) => {
    if (!order || until <= currentTimestamp()) return;
    storeCooldown(order.id, itemId, until);
    setAccessCooldowns((current) => ({ ...current, [itemId]: until }));
    setCooldownNow(currentTimestamp());
  };

  const issueAccessCode = async (itemId: string) => {
    if (!order || (accessCooldowns[itemId] ?? 0) > currentTimestamp()) return;
    setAccessBusy(itemId);
    setAccessError("");
    try {
      const issued = await accountOtpApi.issueCode(order.id, itemId);
      setAccessCodes((current) => ({ ...current, [itemId]: issued }));
      const serverUntil = cooldownFrom(issued.code_cooldown_until);
      const now = currentTimestamp();
      setItemCooldown(itemId, serverUntil > now ? serverUntil : now + ACCESS_CODE_COOLDOWN_MS);
    } catch (failure) {
      if (failure instanceof ApiError) {
        const payload = failure.payload as { code?: string } | undefined;
        if (failure.status === 429 || payload?.code === "otp_access_code_cooldown" || payload?.code === "otp_code_cooldown") {
          const cooldownPayload = failure.payload as { retry_after?: unknown; code_cooldown_until?: unknown; cooldown_until?: unknown };
          const retryAfter = typeof cooldownPayload.retry_after === "number" ? cooldownPayload.retry_after * 1000 : 0;
          const serverUntil = Math.max(
            cooldownFrom(cooldownPayload.code_cooldown_until),
            cooldownFrom(cooldownPayload.cooldown_until),
          );
          const now = currentTimestamp();
          setItemCooldown(itemId, serverUntil > now ? serverUntil : now + (retryAfter > 0 ? retryAfter : ACCESS_CODE_COOLDOWN_MS));
        } else if (payload?.code === "otp_unavailable") {
          setAccessError("Layanan ambil OTP belum aktif. Hubungi dukungan Necly dengan nomor pesanan ini.");
        } else if (payload?.code === "order_not_approved") {
          setAccessError("Kode akses baru bisa dikirim setelah admin mengirim akun pesanan ini.");
        } else {
          setAccessError(failure.message);
        }
      } else {
        setAccessError("Kode akses gagal dikirim ulang. Coba lagi sebentar lagi.");
      }
    } finally {
      setAccessBusy("");
    }
  };

  const copyAccessCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(""), 2000);
    } catch {
      setAccessError("Kode tidak dapat disalin otomatis. Salin kode yang tampil secara manual.");
    }
  };

  // Hitung status pengiriman akses berdasarkan status order dan data akses
  const computeDeliveryStatus = (order: ApiOrder, access: ApiAccountAccessResponse | null): "preparing" | "sent" | "ready" | "unavailable" => {
    const paidStatuses = new Set(["paid", "fulfilling", "processing", "shipped", "delivered", "completed"]);
    const failedStatuses = new Set(["cancelled", "canceled", "expired", "refunded"]);

    if (!paidStatuses.has(order.status) || failedStatuses.has(order.status)) {
      return "unavailable";
    }
    if (!access || access.items.length === 0) {
      return "preparing";
    }
    const hasSentAccess = access.items.some(
      (item) => item.access_code_status === "valid" || item.access_code_status === "expired",
    );
    if (hasSentAccess) {
      return "sent";
    }
    if (access.items.some((item) => item.access_code_status === "unavailable")) {
      return "preparing";
    }
    return "ready";
  };

  const deliveryStatus = order ? computeDeliveryStatus(order, access) : "unavailable";

  const deliveryStatusInfo = (() => {
    switch (deliveryStatus) {
      case "preparing":
        return {
          label: "Akses akun sedang disiapkan",
          description: "Tim kami sedang memproses pengiriman akun ke email Anda. Mohon tunggu sebentar.",
          icon: <LoaderCircle className="commerce-spin" size={20} style={{ color: "var(--brand)" }} />,
          tone: "status-warning",
        };
      case "sent":
        return {
          label: "Akses terkirim ke email",
          description: "Email berisi detail akses akun telah dikirim ke email pembeli terverifikasi. Periksa kotak masuk (dan spam).",
          icon: <Truck size={20} style={{ color: "var(--success)" }} />,
          tone: "status-success",
        };
      case "ready":
        return {
          label: "Akses siap — lihat di halaman pesanan",
          description: "Detail akses akun tersedia di halaman ini. Anda juga bisa meminta kirim ulang email jika diperlukan.",
          icon: <Check size={20} style={{ color: "var(--success)" }} />,
          tone: "status-success",
        };
      case "unavailable":
      default:
        return {
          label: "Pengiriman belum tersedia",
          description: "Akses akun akan dikirim setelah pembayaran dikonfirmasi dan pesanan disetujui.",
          icon: <KeyRound size={20} style={{ color: "var(--muted)" }} />,
          tone: "status-info",
        };
    }
  })();

  const canResendAccessEmail = ["sent", "ready"].includes(deliveryStatus);

  const handleResendAccessEmail = async () => {
    if (!order || resendingAccess) return;
    setResendingAccess(true);
    setResendAccessNotice("");
    setResendAccessError("");
    try {
      // Endpoint resend email akses akun (backend WIP: POST /orders/:id/resend-access)
      await fetch(`${process.env.NEXT_PUBLIC_API_URL}/orders/${encodeURIComponent(order.id)}/resend-access`, {
        method: "POST",
        credentials: "include",
      });
      setResendAccessNotice("Email akses akun telah dikirim ulang ke email pembeli terverifikasi.");
      // Refresh status akses
      try {
        const accessData = await accountOtpApi.listAccess(order.id);
        setAccess(accessData);
      } catch {
        // biarkan
      }
    } catch {
      setResendAccessError("Gagal mengirim ulang email akses. Silakan coba lagi atau hubungi dukungan.");
    } finally {
      setResendingAccess(false);
    }
  };

  if (loading) {
    return (
      <div className="card" style={{ padding: 40, textAlign: "center" }}>
        <RefreshCw className="commerce-spin" size={24} style={{ margin: "0 auto 12px", color: "var(--brand)" }} />
        <p className="muted">Memuat pesanan…</p>
      </div>
    );
  }

  if (error) {
    if (error.kind === "not_found") {
      return (
        <div className="card" style={{ padding: 40, textAlign: "center" }}>
          <PackageCheck size={32} style={{ margin: "0 auto 12px", color: "var(--muted)" }} />
          <h1 className="h3">Pesanan tidak ditemukan</h1>
          <p className="muted" style={{ marginTop: 8 }}>{error.message}</p>
          <Link className="button button-primary button-sm" style={{ marginTop: 16 }} href="/products">Kembali ke katalog</Link>
        </div>
      );
    }
    if (error.kind === "unauthorized") {
      return (
        <div className="card" style={{ padding: 40, textAlign: "center" }}>
          <CreditCard size={32} style={{ margin: "0 auto 12px", color: "var(--brand)" }} />
          <h1 className="h3">Masuk untuk melihat pesanan</h1>
          <p className="muted" style={{ marginTop: 8 }}>{error.message}</p>
          <Link className="button button-primary button-sm" style={{ marginTop: 16 }} href={`/login?redirect=/orders/${encodeURIComponent(orderId)}`}>Masuk</Link>
        </div>
      );
    }
    return (
      <div className="card" style={{ padding: 40, textAlign: "center", borderColor: "var(--danger)" }}>
        <PackageCheck size={32} style={{ margin: "0 auto 12px", color: "var(--danger)" }} />
        <h1 className="h3">Tidak dapat memuat pesanan</h1>
        <p className="muted" style={{ marginTop: 8 }}>{error.message}</p>
        <button className="button button-primary button-sm" style={{ marginTop: 16 }} type="button" onClick={() => setReloadToken((value) => value + 1)}>Coba lagi</button>
      </div>
    );
  }

  if (!order) return null;

  const normalizedStatus = normalizeOrderStatus(order.status);
  const steps = normalizedStatus ? getOrderSteps(normalizedStatus) : [];
  const latestPayment = order.payments?.at(-1);
  const pendingPayment = [...(order.payments ?? [])].reverse().find((payment) => payment.status === "pending");
  const updatedAt = order.updated_at || order.created_at;
  const hasAddress = Boolean(order.shipping_address?.trim());
  const hasNotes = Boolean(order.notes?.trim());

  return (
    <>
      <header className="page-hero">
        <div className="container page-hero-row">
          <div>
            <Link className="order-back-link" href="/orders">Semua pesanan</Link>
            <h1 className="h1 order-detail-title">Detail &amp; Progres Pesanan</h1>
            <div className="order-header-number">
              <span>Nomor Pesanan:</span>
              <OrderNumberCopy className="order-header-copy" number={order.number} showHelp={false} />
            </div>
          </div>
          <div className="order-header-meta">
            {DEMO_MODE ? <span className="badge status-info">Pesanan sandbox</span> : <StatusBadge status={order.status} />}
            <span className="muted small">Terakhir diperbarui {updatedAt ? formatDateTimeID(updatedAt) : "—"}</span>
          </div>
        </div>
      </header>
      <div className="container order-layout">
        <div style={{ display: "grid", gap: 15 }}>
          {DEMO_MODE && <div className="demo-banner"><PackageCheck size={16} /><span>Ini adalah status pesanan contoh. Tidak ada layanan yang dibeli dan tidak ada operator yang ditugaskan.</span></div>}
          {!normalizedStatus && <div className="demo-banner" role="alert"><PackageCheck size={16} /><span>Status pesanan tidak dikenali. Hubungi tim dukungan sebelum melanjutkan.</span></div>}
          {(order.status === "cancelled" || order.status === "refunded") && (
            <div className="demo-banner" role="status">
              <PackageCheck size={16} />
              <span>
                Langganan ini sudah dihentikan. Akses akun dan kode OTP untuk pesanan ini tidak berlaku lagi.
                Hubungi dukungan Necly bila Anda memerlukan bantuan lain.
              </span>
            </div>
          )}
          {access && access.items.length > 0 && (
            <section className="card order-access" style={{ padding: 27 }}>
              <h2 className="h3"><KeyRound size={17} aria-hidden="true" /> Akses akun &amp; OTP</h2>

              {/* Status pengiriman akses */}
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 12,
                  padding: 16,
                  borderRadius: 8,
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  marginBottom: 16,
                }}
                role="status"
              >
                <div style={{ flexShrink: 0 }}>{deliveryStatusInfo.icon}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <span className={`badge ${deliveryStatusInfo.tone}`}>{deliveryStatusInfo.label}</span>
                  </div>
                  <p className="muted small" style={{ margin: 0 }}>{deliveryStatusInfo.description}</p>
                </div>
                {canResendAccessEmail && (
                  <button
                    className="button button-secondary button-sm"
                    type="button"
                    onClick={handleResendAccessEmail}
                    disabled={resendingAccess}
                    style={{ alignSelf: "flex-start" }}
                  >
                    {resendingAccess ? <LoaderCircle className="commerce-spin" size={14} /> : <>Kirim email <RefreshCw size={14} /></>}
                  </button>
                )}
              </div>
              {resendAccessNotice && <p className="notice success" role="status" style={{ marginTop: 12 }}>{resendAccessNotice}</p>}
              {resendAccessError && <p className="notice" role="alert" style={{ marginTop: 12, color: "var(--danger)" }}>{resendAccessError}</p>}
              <p className="muted small" style={{ marginTop: 8 }}>
                Kode akses otomatis dikirim bersama email akun dan berlaku selama 5 menit. Ikuti alur
                login platform dengan email dan password akun. Buka halaman Ambil OTP hanya jika platform
                meminta verifikasi email/OTP; kode akses bukan password akun maupun OTP platform.
              </p>
              {!access.otp_inbox_ready && (
                <div className="demo-banner" role="status">
                  <KeyRound size={16} />
                  <span>Layanan ambil OTP belum aktif. Hubungi dukungan Necly dengan menyertakan nomor pesanan.</span>
                </div>
              )}
              {accessError && <p className="otp-alert" role="alert">{accessError}</p>}
              <div className="order-access-list">
                {access.items.map((item) => {
                  const issuedCandidate = accessCodes[item.order_item_id];
                  const issued = issuedCandidate && cooldownFrom(issuedCandidate.expires_at) > cooldownNow
                    ? issuedCandidate
                    : undefined;
                  const cooldownUntil = accessCooldowns[item.order_item_id] ?? 0;
                  const coolingDown = cooldownUntil > cooldownNow;
                  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - cooldownNow) / 1000));
                  const cooldownLabel = `${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, "0")}`;
                  const automaticExpiresAt = cooldownFrom(item.access_code_expires_at);
                  const automaticCodeValid = item.access_code_status === "valid"
                    && (automaticExpiresAt === 0 || automaticExpiresAt > cooldownNow);
                  const automaticCodeExpired = item.access_code_status === "expired"
                    || (item.access_code_status === "valid" && automaticExpiresAt > 0 && automaticExpiresAt <= cooldownNow);
                  const automaticCodeUnavailable = item.access_code_status === "unavailable";
                  const canResend = automaticCodeExpired && !coolingDown;
                  // Mailbox pusat bisa aktif sementara akun tertentu tetap tanpa
                  // app password, jadi kesiapan dicek per akun juga.
                  const otpReady = access.otp_inbox_ready && item.otp_ready !== false;
                  return (
                    <div className="order-access-row" key={`${item.order_item_id}-${item.account_email}`}>
                      <div>
                        <strong>{item.product_name}</strong>
                        <p className="muted small" style={{ margin: "3px 0 0" }}>
                          {item.account_label} · {item.duration_name}
                        </p>
                        <p className="order-access-email"><MailIcon /> {item.account_email}</p>
                        {/chatgpt/i.test(item.product_name) && (
                          <p className="order-access-login-guide">
                            <strong>Alur login ChatGPT:</strong> buka ChatGPT → masukkan email akun → klik
                            Lanjut → masukkan password akun. Ambil OTP hanya jika ChatGPT kemudian meminta
                            verifikasi email/OTP.
                          </p>
                        )}
                      </div>
                      {issued ? (
                        <div className="order-access-code">
                          <code>{issued.code}</code>
                          <span className="muted small">Berlaku sampai {formatDateTimeID(issued.expires_at)}</span>
                          <div className="order-access-actions">
                            <button className="button button-secondary button-sm" type="button" onClick={() => copyAccessCode(issued.code)}>
                              {copiedCode === issued.code ? <><Check size={14} /> Tersalin</> : <><ClipboardCopy size={14} /> Salin kode</>}
                            </button>
                            <Link
                              className="button button-primary button-sm"
                              href={`/otp?email=${encodeURIComponent(item.account_email)}&code=${encodeURIComponent(issued.code)}`}
                            >
                              Buka halaman Ambil OTP
                            </Link>
                          </div>
                          <span className="muted small">
                            {issued.email_sent ? "Kode akses juga dikirim ke email akun Necly Anda." : "Kode akses tampil di sini; email kode tidak terkirim."}
                          </span>
                          <button
                            className="button button-secondary button-sm"
                            type="button"
                            disabled={!otpReady || coolingDown || accessBusy === item.order_item_id}
                            onClick={() => issueAccessCode(item.order_item_id)}
                          >
                            {accessBusy === item.order_item_id ? "Membuat kode…" : coolingDown ? `Buat ulang dalam ${cooldownLabel}` : "Buat ulang kode akses OTP"}
                          </button>
                          {coolingDown && <span className="otp-cooldown-message" role="status">{ACCESS_CODE_COOLDOWN_COPY}</span>}
                        </div>
                      ) : (
                        <div className="order-access-code">
                          {!otpReady || automaticCodeUnavailable ? (
                            <span className="otp-alert" role="status">
                              Layanan OTP untuk akun ini belum disiapkan. Hubungi dukungan Necly dengan menyertakan nomor pesanan.
                            </span>
                          ) : automaticCodeValid ? (
                            <>
                              <span className="badge status-success" role="status">Kode akses sudah dikirim lewat email</span>
                              <span className="muted small">
                                {item.access_code_expires_at
                                  ? `Berlaku sampai ${formatDateTimeID(item.access_code_expires_at)}.`
                                  : "Kode berlaku selama 5 menit sejak email dikirim."}
                              </span>
                              <Link
                                className="button button-primary button-sm"
                                href={`/otp?email=${encodeURIComponent(item.account_email)}`}
                              >
                                Buka halaman Ambil OTP
                              </Link>
                              <span className="otp-cooldown-message">
                                Salin kode akses dari email pengiriman. Demi keamanan, kode tidak ditampilkan atau disimpan di halaman ini.
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="muted small" role="status">
                                {automaticCodeExpired
                                  ? "Kode akses dari email pengiriman sudah kedaluwarsa."
                                  : "Periksa email pengiriman untuk kode akses yang berlaku 5 menit."}
                              </span>
                              {automaticCodeExpired && (
                                <button
                                  className="button button-secondary button-sm"
                                  type="button"
                                  disabled={!canResend || accessBusy === item.order_item_id}
                                  onClick={() => issueAccessCode(item.order_item_id)}
                                >
                                  {accessBusy === item.order_item_id ? "Mengirim ulang…" : coolingDown ? `Kirim ulang dalam ${cooldownLabel}` : "Kirim ulang kode akses"}
                                </button>
                              )}
                              {coolingDown && <span className="otp-cooldown-message" role="status">{ACCESS_CODE_COOLDOWN_COPY}</span>}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          <section className="card" style={{ padding: 27 }}>
            <h2 className="h3">Progres Pesanan</h2>
            {steps.length > 0 ? (
              <div className="order-timeline">
                {steps.map((step) => (
                  <div className={cn("order-step", step.state)} key={step.label}>
                    <span className="order-step-mark">{step.state === "complete" ? <Check size={13} /> : <Circle size={8} fill="currentColor" />}</span>
                    <div>
                      <strong style={{ fontSize: 12 }}>{step.label}</strong>
                      <p className="muted" style={{ margin: "3px 0 0", fontSize: 10 }}>
                        {step.state === "complete" ? "Selesai dan dicatat" : step.state === "current" ? "Tahap saat ini" : step.state === "cancelled" ? "Pesanan tidak akan dilanjutkan" : "Dimulai setelah tahap sebelumnya"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">Status pesanan belum dapat dipetakan.</p>
            )}
          </section>
          <section className="card" style={{ padding: 27 }}>
            <h2 className="h3">Detail pembayaran</h2>
            <div className="summary-lines">
              <div className="summary-line"><span>Subtotal</span><strong>{formatIDR(order.subtotal)}</strong></div>
              {order.discount > 0 && <div className="summary-line"><span>Diskon</span><strong style={{ color: "var(--success)" }}>-{formatIDR(order.discount)}</strong></div>}
              <div className="summary-line summary-total"><span>Total</span><strong>{formatIDR(order.total)}</strong></div>
              {order.payment_due_at && <div className="summary-line"><span>Batas pembayaran</span><strong>{formatDateTimeID(order.payment_due_at)}</strong></div>}
            </div>
            {latestPayment && (
              <p className="muted small" style={{ margin: "14px 0 0" }}>
                Pembayaran terakhir: <strong>{paymentStatusLabels[latestPayment.status] ?? orderStatusLabel(latestPayment.status)}</strong> · {formatIDR(latestPayment.amount)}
                {latestPayment.paid_at ? ` · ${formatDateTimeID(latestPayment.paid_at)}` : ""}
              </p>
            )}
            {pendingPayment?.checkout_url && (
              <a className="button button-primary button-sm" style={{ marginTop: 16 }} href={pendingPayment.checkout_url} rel="noreferrer">
                Lanjutkan ke pembayaran <ExternalLink size={14} />
              </a>
            )}
          </section>
          <section className="card order-items-card" style={{ padding: 27 }}>
            <h2 className="h3">Item Pesanan</h2>
            <div className="order-items-list">
              {(order.items ?? []).map((item) => (
                <div key={item.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "center", paddingBottom: 12, borderBottom: "1px solid var(--border)" }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{item.product_name}</strong>
                    <p className="muted" style={{ margin: "2px 0 0", fontSize: 11 }}>
                      {item.duration_name} × {item.quantity}
                      {item.device_count ? ` · ${item.device_count} perangkat` : ""}
                    </p>
                  </div>
                  <span className="tabular" style={{ fontSize: 13 }}>{formatIDR(item.line_total ?? item.unit_price * item.quantity)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
        <aside style={{ display: "grid", alignSelf: "start", gap: 15 }}>
          {(hasAddress || hasNotes) && (
            <section className="card" style={{ padding: 22 }}>
              <h2 className="h3">Detail tambahan</h2>
              <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
                {hasAddress && <span className="muted small">{order.shipping_address}</span>}
                {hasNotes && <span className="muted small">{order.notes}</span>}
              </div>
            </section>
          )}
          <section className="card order-help-card" style={{ padding: 22 }}>
            <h2 className="h3">Butuh Bantuan?</h2>
            <p className="muted small">Salin nomor pesanan saat menghubungi tim dukungan Necly atau membuat laporan.</p>
            <Link className="button button-warning button-sm order-help-report" href="/laporan-kendala">Laporkan kendala</Link>
          </section>
        </aside>
      </div>
    </>
  );
}

export function OrderClient({ orderId }: OrderClientProps) {
  return (
    <Suspense fallback={<div className="card" style={{ padding: 40, textAlign: "center" }}><LoaderCircle className="commerce-spin" size={24} style={{ margin: "0 auto 12px" }} /><p className="muted">Memuat pesanan…</p></div>}>
      <OrderClientInner orderId={orderId} />
    </Suspense>
  );
}
