"use client";

import { Check, ClipboardCopy, KeyRound, LoaderCircle, Mail, PlayCircle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type FormEvent, useState } from "react";
import { ApiError, DEMO_MODE, accountOtpApi, type ApiOTPLookup } from "@/lib/api";

type FieldErrors = { email?: string; code?: string };

const errorCopy: Record<string, string> = {
  otp_access_invalid: "Email atau kode akses tidak cocok. Pastikan email akun dan kode akses diisi persis seperti yang tertera.",
  otp_not_found: "Belum ada email OTP baru untuk akun ini. Tunggu beberapa saat setelah platform mengirim kode, lalu coba lagi.",
  otp_unavailable: "Layanan ambil OTP sedang belum tersedia. Hubungi dukungan Necly dengan menyertakan nomor pesanan Anda.",
  otp_lookup_failed: "Email OTP belum dapat dibaca. Coba lagi sebentar lagi atau hubungi dukungan.",
};

function OtpForm({ initialEmail, initialCode }: { initialEmail: string; initialCode: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState(initialCode);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ApiOTPLookup | null>(null);
  const [resultEmail, setResultEmail] = useState("");
  const [copied, setCopied] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: FieldErrors = {};
    const cleanEmail = email.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) next.email = "Masukkan email akun yang valid.";
    if (cleanCode.length < 8) next.code = "Masukkan kode akses yang lengkap.";
    setErrors(next);
    setSubmitError("");
    setResult(null);
    setResultEmail("");
    setCopied(false);
    if (Object.keys(next).length) return;

    if (DEMO_MODE) {
      setResult({ otp: "482913", received_at: new Date().toISOString() });
      setResultEmail(cleanEmail);
      return;
    }

    setLoading(true);
    try {
      const response = await accountOtpApi.lookup(cleanEmail, cleanCode);
      setResult(response);
      setResultEmail(cleanEmail);
    } catch (error) {
      if (error instanceof ApiError) {
        const payload = error.payload as { code?: string } | undefined;
        setSubmitError(errorCopy[payload?.code ?? ""] ?? error.message);
      } else {
        setSubmitError("Gagal mengambil OTP. Periksa koneksi Anda lalu coba lagi.");
      }
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.otp);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setSubmitError("Kode OTP tidak dapat disalin otomatis. Salin kode yang tampil secara manual.");
    }
  };

  return (
    <section className="container otp-page">
      <header className="otp-head">
        <span className="eyebrow">Bantuan akses</span>
        <h1 className="h1 otp-title">Ambil kode OTP akun</h1>
        <p className="lede otp-lede">
          Buka halaman ini hanya jika platform meminta verifikasi email/OTP. Masukkan email akun dan
          kode akses dari email pengiriman untuk mengambil email OTP terbaru tanpa membuka email akun.
        </p>
      </header>

      <div className="otp-grid">
        <form className="card otp-form" onSubmit={submit} noValidate>
          <div className="otp-form-heading">
            <Mail size={18} aria-hidden="true" />
            <div>
              <h2 className="h3">Email akun &amp; kode akses</h2>
              <p className="muted small">
                Kode akses digunakan untuk mengambil email OTP, bukan sebagai password akun.
              </p>
            </div>
          </div>

          <label className="field">
            <span className="label">Email akun <span className="commerce-required" aria-hidden="true">*</span></span>
            <input
              className="input"
              name="email"
              type="email"
              autoComplete="off"
              placeholder="contoh: akun@contoh.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={Boolean(errors.email)}
              required
            />
            {errors.email && <span className="field-error" role="alert">{errors.email}</span>}
          </label>

          <label className="field">
            <span className="label">Kode akses <span className="commerce-required" aria-hidden="true">*</span></span>
            <input
              className="input otp-code-input"
              name="code"
              autoComplete="one-time-code"
              spellCheck={false}
              placeholder="Contoh: ABCD234567"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              aria-invalid={Boolean(errors.code)}
              maxLength={16}
              required
            />
            {errors.code && <span className="field-error" role="alert">{errors.code}</span>}
            <span className="otp-hint">
              Salin kode akses dari email pengiriman akun. Kode akses berlaku 5 menit dan berbeda dari OTP platform.
            </span>
          </label>

          {submitError && <p className="otp-alert" role="alert">{submitError}</p>}

          <button className="button button-primary" type="submit" disabled={loading}>
            {loading ? <><LoaderCircle className="commerce-spin" size={16} /> Membaca email OTP…</> : "Ambil kode OTP"}
          </button>

          <p className="otp-security">
            <ShieldCheck size={15} aria-hidden="true" />
            Kode akses hanya berlaku untuk akun yang Anda beli. Jangan bagikan kode ini kepada siapa pun.
          </p>
        </form>

        <aside className="otp-side">
          {result ? (
            <section className="card otp-result" aria-live="polite">
              <span className="badge status-success">Kode OTP ditemukan</span>
              {resultEmail && (
                <p className="muted small" data-testid="otp-result-email">
                  Untuk akun: <strong>{resultEmail}</strong>
                </p>
              )}
              <p className="muted small">Masukkan kode ini pada layar verifikasi platform. Kode biasanya berlaku beberapa menit.</p>
              <output className="otp-code">{result.otp}</output>
              <button className="button button-primary button-sm" type="button" onClick={copy}>
                {copied ? <><Check size={15} /> Tersalin</> : <><ClipboardCopy size={15} /> Salin kode OTP</>}
              </button>
              {result.received_at && (
                <p className="muted small">
                  Diterima {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(result.received_at))} WIB
                </p>
              )}
              <p className="otp-result-note">
                Kode OTP baru akan menggantikan kode lama. Jika kode ini ditolak, tunggu email berikutnya lalu ambil ulang.
              </p>
            </section>
          ) : (
            <>
              <section className="card otp-help">
                <KeyRound size={18} aria-hidden="true" />
                <h2 className="h3">Login ChatGPT terlebih dahulu</h2>
                <ol className="otp-steps">
                  <li>Buka ChatGPT, masukkan email akun, lalu klik <strong>Lanjut</strong>.</li>
                  <li>Masukkan password akun pada langkah berikutnya.</li>
                  <li>Hanya jika ChatGPT meminta verifikasi email/OTP, kembali ke halaman ini untuk mengambil OTP.</li>
                </ol>
              </section>
              <section className="card otp-help">
                <KeyRound size={18} aria-hidden="true" />
                <h2 className="h3">Belum menemukan kode akses?</h2>
                <ol className="otp-steps">
                  <li>Buka email pengiriman akun dari Necly.</li>
                  <li>Salin kode akses 10 karakter yang berlaku selama 5 menit.</li>
                  <li>Jika sudah kedaluwarsa, buka detail pesanan untuk meminta kirim ulang.</li>
                </ol>
                <Link className="button button-secondary button-sm" href="/orders">Buka pesanan saya</Link>
              </section>
            </>
          )}
          <section className="card otp-video-slot" aria-label="Video tutorial penggunaan OTP">
            <span className="otp-video-slot-icon" aria-hidden="true"><PlayCircle size={20} /></span>
            <div>
              <h2 className="h3">Video tutorial segera hadir</h2>
              <p className="muted small">
                Kami sedang menyiapkan panduan singkat berisi cara membuat kode akses dan mengambil OTP.
                Sementara itu, ikuti langkah teks di atas; alur pengambilan OTP tetap dapat digunakan.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
}

function OtpFormShell() {
  const searchParams = useSearchParams();
  const initialEmail = searchParams.get("email") ?? "";
  const initialCode = (searchParams.get("code") ?? "").toUpperCase();
  return <OtpForm key={`${initialEmail}:${initialCode}`} initialEmail={initialEmail} initialCode={initialCode} />;
}

export default function AccountOtpPage() {
  return (
    <Suspense fallback={<section className="container otp-page"><p className="muted">Memuat halaman…</p></section>}>
      <OtpFormShell />
    </Suspense>
  );
}
