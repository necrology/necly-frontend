"use client";

import {
  AlertTriangle,
  ClipboardList,
  Eye,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { MetricCard } from "@/components/metric-card";
import { DashboardTableSkeleton } from "@/components/dashboard-skeleton";
import { Modal } from "@/components/modal";
import { PageHeader } from "@/components/page-header";
import { SearchableSelect } from "@/components/searchable-select";
import { StatusBadge } from "@/components/status-badge";
import { services } from "@/data/seed";
import { ApiError, adminApi, apiErrorCode, bootstrapAuth, DEMO_MODE } from "@/lib/api";
import type { ApiInventoryAccount, ApiInventoryOTP, ApiProduct } from "@/lib/api";
import {
  mapApiInventoryAccountToManaged,
  mapApiInventorySlotAssignment,
  isLowSlot,
  hasSellableSlots,
  hasSlotRows,
  sellableSlotCount,
  creatableSlotCount,
  type ManagedAccount,
  type ManagedSlot,
} from "@/lib/admin-mappers";

const STATUS_OPTIONS = [
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Nonaktif" },
  { value: "expired", label: "Kedaluwarsa" },
] as const;

type AccountStatus = (typeof STATUS_OPTIONS)[number]["value"];

type AccountFormState = {
  mode: "create" | "edit";
  accountId?: string;
  productId: string;
  label: string;
  /** Email akun, aman ditampilkan. Bukan secret. */
  accountEmail: string;
  /** Write-only: tidak pernah diprefill dari API. */
  accountPassword: string;
  /** Write-only: app password Gmail untuk membaca OTP langsung dari mailbox. */
  mailboxAppPassword: string;
  status: AccountStatus;
  expires: string;
  sharingLimit: string;
  /** NEC-258: opsi membuat slot langsung saat akun dibuat. */
  initialSlots: string;
  /** Paket untuk slot awal; dipakai backend NEC-258. */
  initialPriceId: string;
  otpSecret: string;
  clearOtp: boolean;
};

type DetailState = {
  loading: boolean;
  error: string | null;
  account: ManagedAccount | null;
  slots: ManagedSlot[];
};

type DeleteTarget = {
  account: ManagedAccount;
  error: string | null;
};

type OtpState = {
  accountId: string;
  label: string;
  loading: boolean;
  error: string | null;
  code: string | null;
  remaining: number;
  period: number;
};

type SlotFormState = {
  accountId: string;
  label: string;
  priceId: string;
  quantity: string;
  error: string;
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value?: string | null) {
  if (!value) return "Tanpa batas";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Tanpa batas";
  return dateFormatter.format(date);
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date);
}

function toDateInput(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function toExpiresAt(value: string) {
  return `${value}T00:00:00Z`;
}

function statusLabel(value: string) {
  return STATUS_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

function otpInboxBadge(account: ManagedAccount) {
  switch (account.otpInboxSource) {
    case "direct":
      return { label: "Siap", tone: "status-success", detail: "OTP dibaca langsung dari mailbox akun." };
    case "central":
      return { label: "Mailbox pusat", tone: "status-warning", detail: "OTP memakai mailbox pusat, bukan mailbox akun ini." };
    default:
      return { label: "Belum siap", tone: "status-danger", detail: "Belum ada inbox OTP yang siap untuk akun ini." };
  }
}

/**
 * Backend NEC-121 menerima field kredensial terpisah. Bila endpoint lama
 * menolak field baru, permintaan diulang sekali dengan `credentials` gabungan
 * supaya dashboard tetap kompatibel selama masa transisi.
 */
function shouldRetryWithLegacyCredentials(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 400) return false;
  const message = error.message.toLowerCase();
  return /account_email|account_password|mailbox_app_password|unknown field|field.*tidak/.test(message);
}

function daysLabel(days: number | null) {
  if (days === null) return "Tanpa batas";
  if (days <= 0) return "Kedaluwarsa";
  return `${days} hari lagi`;
}

/**
 * Headroom pembuatan tidak sama dengan stok siap jual. Pakai `creatable_slots`
 * dari NEC-258 bila tersedia; untuk payload lama turunkan dari batas sharing
 * dikurangi baris slot yang sudah ada. Untuk akun tanpa slot, tampilkan angka
 * headroom apa adanya sesuai kontrak NEC-259.
 */
function slotCapacityLabel(account: ManagedAccount) {
  const sellable = Math.max(sellableSlotCount(account), 0);
  const headroom = creatableSlotCount(account);
  if (sellable === 0) {
    return headroom > 0 ? `0 siap jual · ${headroom} kuota belum dibuat` : "0 siap jual";
  }
  return headroom > 0 ? `${sellable} siap jual · ${headroom} kuota belum dibuat` : `${sellable} siap jual`;
}

function slotStatusBadge(account: ManagedAccount) {
  if (!isLowSlot(account)) return null;
  if (creatableSlotCount(account) <= 0) {
    return { label: "Kapasitas penuh — siapkan atau beli akun baru", tone: "status-warning" };
  }
  return {
    label: hasSlotRows(account) ? "Tidak ada slot siap jual — buat slot dulu" : "Belum ada slot — buat slot dulu",
    tone: "status-danger",
  };
}

/** Boleh membuat slot bila akun aktif, tidak perlu review, dan masih punya headroom. */
function canCreateSlots(account: ManagedAccount) {
  if (account.needsReview) return false;
  if (account.status !== "active") return false;
  if (account.daysRemaining !== null && account.daysRemaining <= 0) return false;
  if (typeof account.canCreateSlots === "boolean") return account.canCreateSlots;
  return creatableSlotCount(account) > 0;
}

function paymentLabel(value?: string | null) {
  if (!value) return "—";
  return value;
}

function describeAccountError(error: unknown, action: "load" | "save" | "delete" | "otp" | "slot") {
  if (error instanceof ApiError) {
    const code = apiErrorCode(error);
    switch (code) {
      case "otp_not_configured":
        return "Secret OTP belum diatur untuk akun ini. Tambahkan secret TOTP lewat menu edit akun.";
      case "rate_limited":
        return "Terlalu banyak permintaan OTP. Tunggu sekitar satu menit lalu coba lagi.";
      case "needs_review":
        return "Akun ini masih di atas batas lima pengguna. Turunkan limit sharing ke 5 atau kurang sebelum menambah kuota akun.";
      case "sharing_limit_exceeded":
        return "Kapasitas akun tidak mencukupi. Kurangi jumlah kuota akun atau naikkan limit sharing (maksimal 5).";
      case "inventory_account_in_use":
        return "Akun tidak dapat dihapus karena masih memiliki kuota akun yang terpakai, dipesan, atau tertaut pesanan.";
      case "inventory_account_unavailable":
        return "Akun tidak aktif atau sudah kedaluwarsa. Pilih akun lain atau perbarui masa aktifnya.";
      case "inventory_account_mismatch":
        return "Akun yang dipilih bukan milik produk paket ini.";
      case "invalid_input":
        return error.message || "Data akun tidak valid.";
      default:
        break;
    }

    switch (error.status) {
      case 400:
        return error.message || "Data akun tidak valid. Periksa limit sharing 1–5 dan format secret OTP.";
      case 401:
        return "Sesi berakhir. Silakan masuk kembali lalu coba lagi.";
      case 403:
        return "Anda tidak diizinkan mengelola akun.";
      case 404:
        return action === "load"
          ? "Akun tidak ditemukan. Muat ulang daftar akun."
          : "Data akun tidak ditemukan. Muat ulang daftar akun.";
      case 409:
        return action === "delete"
          ? "Akun tidak dapat dihapus karena masih dipakai. Lepaskan semua kuota akun terlebih dahulu."
          : error.message || "Perubahan bertentangan dengan kapasitas atau status akun saat ini.";
      case 429:
        return "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.";
      default:
        return `Gagal memproses akun (HTTP ${error.status}): ${error.message}`;
    }
  }
  return error instanceof Error ? error.message : "Gagal memproses akun.";
}

type ProductOption = {
  id: string;
  name: string;
  prices: Array<{ id: string; label: string }>;
};

function mapProduct(product: ApiProduct): ProductOption {
  return {
    id: product.id,
    name: product.name,
    prices: (product.prices ?? [])
      .filter((price) => price.active !== false)
      .map((price) => {
        const days = price.duration_days ?? price.duration?.days ?? 30;
        return {
          id: price.id,
          label: price.duration_name ?? price.duration?.name ?? `${days} hari`,
        };
      }),
  };
}

const DEMO_PRODUCTS: ProductOption[] = services.map((product) => ({
  id: product.id,
  name: product.name,
  prices: product.priceOptions.map((option) => ({ id: option.id, label: option.label })),
}));

function buildDemoAccounts(): ManagedAccount[] {
  const now = Date.now();
  return DEMO_PRODUCTS.slice(0, 5).map((product, index) => {
    const sharingLimit = index === 4 ? 6 : Math.min(5, 2 + index);
    const totalSlots = Math.min(sharingLimit, index + 1);
    const usedSlots = index === 0 ? 0 : Math.min(totalSlots, index);
    const expiresAt = new Date(now + (index + 1) * 20 * 86_400_000).toISOString();
    return {
      id: `demo-account-${index + 1}`,
      productId: product.id,
      productName: product.name,
      label: `Akun ${index + 1}`,
      status: index === 4 ? "inactive" : "active",
      expiresAt,
      daysRemaining: (index + 1) * 20,
      sharingLimit,
      totalSlots,
      availableSlots: totalSlots - usedSlots,
      usedSlots,
      remainingSlots: Math.max(sharingLimit - usedSlots, 0),
      sellableSlots: totalSlots - usedSlots,
      creatableSlots: Math.max(sharingLimit - totalSlots, 0),
      canCreateSlots: totalSlots < sharingLimit,
      hasSlots: totalSlots > 0,
      assignedUsers: usedSlots,
      otpConfigured: index % 2 === 0,
      accountEmail: `akun${index + 1}@necly.test`,
      otpInboxConfigured: index % 3 !== 2,
      otpInboxSource: index % 3 === 0 ? "direct" : index % 3 === 1 ? "central" : "none",
      mailboxAppPasswordConfigured: index % 3 === 0,
      needsReview: sharingLimit > 5,
      sellable: index !== 4,
    };
  });
}

function buildDemoSlots(account: ManagedAccount): ManagedSlot[] {
  const now = Date.now();
  return Array.from({ length: Math.max(account.usedSlots, 1) }, (_, index) => {
    const activatedAt = new Date(now - (index + 2) * 86_400_000).toISOString();
    return {
      id: `demo-slot-${account.id}-${index + 1}`,
      productPriceId: DEMO_PRODUCTS.find((product) => product.id === account.productId)?.prices[0]?.id ?? "demo-price",
      status: index === 0 ? "used" : "reserved",
      name: `Pelanggan ${index + 1}`,
      email: `pelanggan${index + 1}@example.test`,
      orderId: `demo-order-${index + 1}`,
      orderNumber: `ORD-DEMO-00${index + 1}`,
      reservedBy: `demo-user-${index + 1}`,
      paymentStatus: "paid",
      activatedAt,
      accessExpiresAt: new Date(now + (index + 5) * 86_400_000).toISOString(),
      daysRemaining: index + 5,
      reservedUntil: null,
      createdAt: activatedAt,
      updatedAt: activatedAt,
    };
  });
}

function historyFor(account: ManagedAccount, slots: ManagedSlot[]) {
  const rows: Array<{ key: string; at: string; title: string; detail: string }> = [];
  slots.forEach((slot) => {
    const owner = slot.name ?? slot.email ?? slot.orderNumber ?? slot.id;
    if (slot.createdAt) {
      rows.push({
        key: `${slot.id}-created`,
        at: slot.createdAt,
        title: "Kuota akun dibuat",
        detail: `${owner} · ${slot.status}`,
      });
    }
    if (slot.activatedAt) {
      rows.push({
        key: `${slot.id}-activated`,
        at: slot.activatedAt,
        title: "Akses diaktifkan",
        detail: `${owner}${slot.orderNumber ? ` · ${slot.orderNumber}` : ""}`,
      });
    }
    if (slot.accessExpiresAt) {
      rows.push({
        key: `${slot.id}-expires`,
        at: slot.accessExpiresAt,
        title: "Masa akses berakhir",
        detail: `${owner} · ${daysLabel(slot.daysRemaining)}`,
      });
    }
    if (slot.updatedAt && slot.updatedAt !== slot.createdAt) {
      rows.push({
        key: `${slot.id}-updated`,
        at: slot.updatedAt,
        title: "Kuota akun diperbarui",
        detail: `${owner} · ${slot.status}`,
      });
    }
  });
  return rows
    .filter((row) => {
      const time = new Date(row.at).getTime();
      return Number.isFinite(time);
    })
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 20);
}

export default function AccountsPage() {
  const [products, setProducts] = useState<ProductOption[]>(() => (DEMO_MODE ? DEMO_PRODUCTS : []));
  const [accounts, setAccounts] = useState<ManagedAccount[]>(() => (DEMO_MODE ? buildDemoAccounts() : []));
  const [loading, setLoading] = useState(!DEMO_MODE);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailState>({ loading: false, error: null, account: null, slots: [] });

  const [form, setForm] = useState<AccountFormState | null>(null);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [otp, setOtp] = useState<OtpState | null>(null);
  const [slotForm, setSlotForm] = useState<SlotFormState | null>(null);

  const loadAccounts = useCallback(async () => {
    const [catalog, inventory] = await Promise.all([
      adminApi.listProducts({ page: 1, per_page: 100 }),
      adminApi.listInventoryAccounts({ page: 1, per_page: 100 }),
    ]);
    const mappedProducts = ((catalog.products ?? []) as ApiProduct[]).map(mapProduct);
    const productsById = new Map(mappedProducts.map((product) => [product.id, product]));
    const mappedAccounts = ((inventory.accounts ?? []) as ApiInventoryAccount[]).map((account) =>
      mapApiInventoryAccountToManaged(account, productsById.get(account.product_id)?.name),
    );
    setProducts(mappedProducts);
    setAccounts(mappedAccounts);
    return mappedAccounts;
  }, []);

  const refreshAccounts = useCallback(async () => {
    if (DEMO_MODE) return;
    try {
      await loadAccounts();
    } catch (error) {
      setActionError(describeAccountError(error, "load"));
    }
  }, [loadAccounts]);

  useEffect(() => {
    if (DEMO_MODE) return;

    let cancelled = false;

    async function start() {
      try {
        const user = await bootstrapAuth();
        if (cancelled) return;
        if (!user) {
          setLoadError("Sesi tidak valid. Silakan masuk kembali.");
          return;
        }
        if (user.role !== "admin") {
          setLoadError("Akses ditolak: hanya admin yang dapat mengelola akun.");
          return;
        }
        await loadAccounts();
      } catch (error) {
        if (!cancelled) setLoadError(describeAccountError(error, "load"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void start();
    return () => {
      cancelled = true;
    };
  }, [loadAccounts]);

  useEffect(() => {
    if (!otp || otp.loading || !otp.code || otp.remaining <= 0) return;
    const timer = window.setInterval(() => {
      setOtp((current) => {
        if (!current || current.remaining <= 0) return current;
        return { ...current, remaining: Math.max(current.remaining - 1, 0) };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otp]);

  const loadDetail = useCallback(async (accountId: string, keepVisible = false) => {
    if (!keepVisible) {
      setDetail({ loading: true, error: null, account: null, slots: [] });
    }
    try {
      if (DEMO_MODE) {
        const account = accounts.find((item) => item.id === accountId) ?? null;
        setDetail({
          loading: false,
          error: account ? null : "Akun tidak ditemukan.",
          account,
          slots: account ? buildDemoSlots(account) : [],
        });
        return;
      }
      const [apiAccount, slotResponse] = await Promise.all([
        adminApi.getInventoryAccount(accountId),
        adminApi.listInventorySlots(accountId, { page: 1, per_page: 100 }),
      ]);
      setDetail({
        loading: false,
        error: null,
        account: mapApiInventoryAccountToManaged(apiAccount),
        slots: ((slotResponse.slots ?? []) as Parameters<typeof mapApiInventorySlotAssignment>[0][]).map(
          (slot) => mapApiInventorySlotAssignment(slot),
        ),
      });
    } catch (error) {
      setDetail((current) => ({
        loading: false,
        error: describeAccountError(error, "load"),
        account: keepVisible ? current.account : null,
        slots: keepVisible ? current.slots : [],
      }));
    }
  }, [accounts]);

  /** Tutup modal detail dan bersihkan state turunannya (NEC-235). */
  const closeDetail = () => {
    setDetailId(null);
    setDetail({ loading: false, error: null, account: null, slots: [] });
    setSlotForm(null);
  };

  const openDetail = (account: ManagedAccount) => {
    if (detailId === account.id) {
      closeDetail();
      return;
    }
    setDetailId(account.id);
    setSlotForm(null);
    void loadDetail(account.id);
  };

  const visibleAccounts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return accounts.filter((account) => {
      if (statusFilter !== "all" && account.status !== statusFilter) return false;
      if (productFilter !== "all" && account.productId !== productFilter) return false;
      if (!needle) return true;
      return `${account.productName} ${account.label} ${statusLabel(account.status)}`.toLowerCase().includes(needle);
    });
  }, [accounts, productFilter, query, statusFilter]);

  const productOptions = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((product) => map.set(product.id, product.name));
    accounts.forEach((account) => {
      if (!map.has(account.productId)) map.set(account.productId, account.productName);
    });
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [accounts, products]);

  const metrics = useMemo(() => {
    const linkedUsers = accounts.reduce((sum, account) => sum + account.assignedUsers, 0);
    const otpReady = accounts.filter((account) => account.otpInboxConfigured).length;
    const needsReview = accounts.filter((account) => account.needsReview).length;
    const expiring = accounts.filter(
      (account) => account.daysRemaining !== null && account.daysRemaining > 0 && account.daysRemaining <= 7,
    ).length;
    return { linkedUsers, otpReady, needsReview, expiring };
  }, [accounts]);

  const openCreateForm = () => {
    setActionError("");
    setNotice("");
    setFormError("");
    setForm({
      mode: "create",
      productId: products[0]?.id ?? "",
      label: "",
      accountEmail: "",
      accountPassword: "",
      mailboxAppPassword: "",
      status: "active",
      expires: "",
      sharingLimit: "1",
      initialSlots: "0",
      initialPriceId: products[0]?.prices[0]?.id ?? "",
      otpSecret: "",
      clearOtp: false,
    });
  };

  const openEditForm = (account: ManagedAccount) => {
    setActionError("");
    setNotice("");
    setFormError("");
    setForm({
      mode: "edit",
      accountId: account.id,
      productId: account.productId,
      label: account.label,
      // Email bukan secret dan boleh ditampilkan; password/app password selalu kosong.
      accountEmail: account.accountEmail ?? "",
      accountPassword: "",
      mailboxAppPassword: "",
      status: (account.status as AccountStatus) ?? "active",
      expires: toDateInput(account.expiresAt),
      sharingLimit: String(account.sharingLimit),
      initialSlots: "0",
      initialPriceId: "",
      otpSecret: "",
      clearOtp: false,
    });
  };

  const closeForm = () => {
    setForm(null);
    setFormError("");
  };

  const submitAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form) return;

    setFormError("");
    setActionError("");

    const label = form.label.trim();
    const sharingLimit = Number(form.sharingLimit);

    if (!label) {
      setFormError("Label akun wajib diisi.");
      return;
    }
    if (!Number.isInteger(sharingLimit) || sharingLimit < 1 || sharingLimit > 5) {
      setFormError("Limit sharing harus berupa angka bulat antara 1 dan 5.");
      return;
    }
    if (form.mode === "create" && !form.productId) {
      setFormError("Pilih produk untuk akun ini.");
      return;
    }
    const accountEmail = form.accountEmail.trim();
    const accountPassword = form.accountPassword;
    const mailboxAppPassword = form.mailboxAppPassword;
    if (form.mode === "create" && !accountEmail) {
      setFormError("Email akun wajib diisi saat membuat akun.");
      return;
    }
    if (accountEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail)) {
      setFormError("Format email akun tidak valid.");
      return;
    }
    if (form.mode === "create" && !accountPassword.trim()) {
      setFormError("Kata sandi akun wajib diisi saat membuat akun.");
      return;
    }

    const initialSlots = form.mode === "create" ? Number(form.initialSlots || "0") : 0;
    if (form.mode === "create") {
      if (!Number.isInteger(initialSlots) || initialSlots < 0 || initialSlots > sharingLimit) {
        setFormError(`Jumlah slot awal harus berupa angka bulat antara 0 dan ${sharingLimit}.`);
        return;
      }
      if (initialSlots > 0 && !form.initialPriceId) {
        setFormError("Pilih paket untuk slot awal agar akun langsung bisa dijual.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (form.mode === "create") {
        const payload: Record<string, unknown> = {
          product_id: form.productId,
          label,
          account_email: accountEmail,
          account_password: accountPassword,
          sharing_limit: sharingLimit,
        };
        if (mailboxAppPassword) payload.mailbox_app_password = mailboxAppPassword;
        if (form.expires) payload.expires_at = toExpiresAt(form.expires);
        if (form.otpSecret.trim()) payload.otp_secret = form.otpSecret.trim();
        if (initialSlots > 0) {
          payload.initial_slots = initialSlots;
          payload.product_price_id = form.initialPriceId;
        }

        if (DEMO_MODE) {
          const product = products.find((item) => item.id === form.productId);
          setAccounts((current) => [
            {
              id: `demo-account-${Date.now()}`,
              productId: form.productId,
              productName: product?.name ?? "Produk demo",
              label,
              status: "active",
              expiresAt: form.expires ? toExpiresAt(form.expires) : null,
              daysRemaining: null,
              sharingLimit,
              totalSlots: initialSlots,
              availableSlots: initialSlots,
              usedSlots: 0,
              remainingSlots: sharingLimit,
              sellableSlots: initialSlots,
              creatableSlots: Math.max(sharingLimit - initialSlots, 0),
              canCreateSlots: initialSlots < sharingLimit,
              hasSlots: initialSlots > 0,
              assignedUsers: 0,
              otpConfigured: Boolean(form.otpSecret.trim()),
              accountEmail,
              otpInboxConfigured: Boolean(mailboxAppPassword),
              otpInboxSource: mailboxAppPassword ? "direct" : "none",
              mailboxAppPasswordConfigured: Boolean(mailboxAppPassword),
              needsReview: false,
              sellable: true,
            },
            ...current,
          ]);
        } else {
          let created: ApiInventoryAccount;
          try {
            created = await adminApi.createInventoryAccount(payload);
          } catch (error) {
            if (!shouldRetryWithLegacyCredentials(error)) throw error;
            // Fallback untuk backend lama yang belum mengenal field terpisah.
            created = await adminApi.createInventoryAccount({
              product_id: form.productId,
              label,
              sharing_limit: sharingLimit,
              credentials: `${accountEmail}:${accountPassword}`,
              ...(form.expires ? { expires_at: toExpiresAt(form.expires) } : {}),
              ...(form.otpSecret.trim() ? { otp_secret: form.otpSecret.trim() } : {}),
            });
          }
          // NEC-258: backend yang mendukung `initial_slots` langsung membuat slot.
          // Backend lama mengabaikannya, jadi verifikasi lewat GET sebelum membuat
          // slot lewat endpoint terpisah agar tidak terjadi slot ganda.
          if (initialSlots > 0) {
            try {
              const persisted = await adminApi.getInventoryAccount(created.id);
              const persistedTotal = persisted.total_slots ?? 0;
              const persistedSellable = typeof persisted.sellable_slots === "number"
                ? persisted.sellable_slots
                : persisted.available_slots ?? 0;
              if (persistedTotal === 0 && persistedSellable === 0) {
                await adminApi.createInventorySlots({
                  product_price_id: form.initialPriceId,
                  quantity: initialSlots,
                  inventory_account_id: created.id,
                });
              }
            } catch (slotError) {
              closeForm();
              await refreshAccounts();
              setActionError(
                `Akun "${label}" dibuat, tetapi slot awal belum dapat dipastikan: ${describeAccountError(slotError, "slot")} Gunakan tombol "Tambah slot" untuk mencoba lagi.`,
              );
              return;
            }
          }
          // POST selalu membuat akun aktif; kontrak tidak menerima `status`.
          if (form.status !== "active" && created?.id) {
            try {
              await adminApi.updateInventoryAccount(created.id, { status: form.status });
            } catch (error) {
              closeForm();
              await refreshAccounts();
              setActionError(
                `Akun "${label}" dibuat sebagai aktif, tetapi status ${statusLabel(form.status)} gagal diterapkan: ${describeAccountError(error, "save")}`,
              );
              return;
            }
          }
        }

        setNotice(`Akun "${label}" dibuat. Kredensial dan secret OTP disimpan terenkripsi dan tidak ditampilkan kembali.`);
        closeForm();
        await refreshAccounts();
        return;
      }

      const account = accounts.find((item) => item.id === form.accountId);
      if (!account) {
        setFormError("Akun tidak ditemukan. Muat ulang daftar akun.");
        return;
      }

      if (!accountEmail && account.accountEmail) {
        setFormError("Email akun tidak boleh dikosongkan saat edit.");
        return;
      }

      const changes: Record<string, unknown> = {};
      if (label !== account.label) changes.label = label;
      if (form.status !== account.status) changes.status = form.status;
      if (sharingLimit !== account.sharingLimit) changes.sharing_limit = sharingLimit;
      if (form.expires && form.expires !== toDateInput(account.expiresAt)) {
        changes.expires_at = toExpiresAt(form.expires);
      }
      if (accountEmail && accountEmail !== (account.accountEmail ?? "")) changes.account_email = accountEmail;
      // Hanya kirim password/app password bila diisi; kosong berarti pertahankan.
      if (accountPassword) changes.account_password = accountPassword;
      if (mailboxAppPassword) changes.mailbox_app_password = mailboxAppPassword;
      if (form.clearOtp) {
        changes.otp_secret = "";
      } else if (form.otpSecret.trim()) {
        changes.otp_secret = form.otpSecret.trim();
      }

      if (Object.keys(changes).length === 0) {
        setFormError("Tidak ada perubahan untuk disimpan.");
        return;
      }

      if (DEMO_MODE) {
        setAccounts((current) =>
          current.map((item) =>
            item.id === account.id
              ? {
                  ...item,
                  label: (changes.label as string) ?? item.label,
                  status: (changes.status as string) ?? item.status,
                  sharingLimit: (changes.sharing_limit as number) ?? item.sharingLimit,
                  expiresAt: (changes.expires_at as string) ?? item.expiresAt,
                  accountEmail: (changes.account_email as string) ?? item.accountEmail,
                  otpInboxConfigured:
                    Boolean(changes.mailbox_app_password) || item.otpInboxConfigured,
                  otpInboxSource:
                    changes.mailbox_app_password ? "direct" : item.otpInboxSource,
                  mailboxAppPasswordConfigured:
                    Boolean(changes.mailbox_app_password) || item.mailboxAppPasswordConfigured,
                  otpConfigured:
                    changes.otp_secret === ""
                      ? false
                      : Boolean(changes.otp_secret) || item.otpConfigured,
                }
              : item,
          ),
        );
      } else {
        try {
          await adminApi.updateInventoryAccount(account.id, changes);
        } catch (error) {
          const hasSeparateCredential = Boolean(
            changes.account_email || changes.account_password || changes.mailbox_app_password,
          );
          if (!hasSeparateCredential || !shouldRetryWithLegacyCredentials(error)) throw error;
          const legacyChanges: Record<string, unknown> = { ...changes };
          const fallbackEmail = (changes.account_email as string | undefined) ?? account.accountEmail ?? "";
          const fallbackPassword = (changes.account_password as string | undefined) ?? "";
          delete legacyChanges.account_email;
          delete legacyChanges.account_password;
          delete legacyChanges.mailbox_app_password;
          if (fallbackEmail && fallbackPassword) {
            legacyChanges.credentials = `${fallbackEmail}:${fallbackPassword}`;
          }
          await adminApi.updateInventoryAccount(account.id, legacyChanges);
        }
      }

      setNotice(`Akun "${label}" diperbarui. Kredensial dan secret OTP tidak pernah ditampilkan kembali.`);
      closeForm();
      await refreshAccounts();
      if (detailId === account.id) await loadDetail(account.id, true);
    } catch (error) {
      setFormError(describeAccountError(error, "save"));
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setDeleteTarget({ ...deleteTarget, error: null });
    try {
      if (DEMO_MODE) {
        setAccounts((current) => current.filter((item) => item.id !== deleteTarget.account.id));
      } else {
        await adminApi.deleteInventoryAccount(deleteTarget.account.id);
      }
      setNotice(`Akun "${deleteTarget.account.label}" dihapus.`);
      if (detailId === deleteTarget.account.id) {
        setDetailId(null);
        setDetail({ loading: false, error: null, account: null, slots: [] });
      }
      setDeleteTarget(null);
      await refreshAccounts();
    } catch (error) {
      setDeleteTarget({ ...deleteTarget, error: describeAccountError(error, "delete") });
    } finally {
      setSubmitting(false);
    }
  };

  const requestOtp = async (account: ManagedAccount) => {
    setActionError("");
    setOtp({
      accountId: account.id,
      label: account.label,
      loading: true,
      error: null,
      code: null,
      remaining: 0,
      period: 30,
    });
    try {
      let result: ApiInventoryOTP;
      if (DEMO_MODE) {
        result = { code: "123456", expires_in: 30, period: 30 };
        await Promise.resolve();
      } else {
        result = await adminApi.generateInventoryOTP(account.id);
      }
      setOtp((current) =>
        current && current.accountId === account.id
          ? {
              ...current,
              loading: false,
              error: null,
              code: result.code,
              remaining: Math.max(result.expires_in ?? result.period ?? 30, 0),
              period: result.period ?? 30,
            }
          : current,
      );
    } catch (error) {
      setOtp((current) =>
        current && current.accountId === account.id
          ? { ...current, loading: false, code: null, error: describeAccountError(error, "otp") }
          : current,
      );
    }
  };

  const openSlotForm = (account: ManagedAccount) => {
    setActionError("");
    setNotice("");
    const product = products.find((item) => item.id === account.productId);
    setSlotForm({
      accountId: account.id,
      label: account.label,
      priceId: product?.prices[0]?.id ?? "",
      quantity: "1",
      error: "",
    });
  };

  const submitSlot = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slotForm) return;

    const account = accounts.find((item) => item.id === slotForm.accountId);
    if (!account) {
      setSlotForm({ ...slotForm, error: "Akun tidak ditemukan. Muat ulang daftar akun." });
      return;
    }
    if (account.needsReview) {
      setSlotForm({ ...slotForm, error: "Akun perlu review. Turunkan limit sharing ke 5 atau kurang." });
      return;
    }
    if (!slotForm.priceId) {
      setSlotForm({ ...slotForm, error: "Pilih paket untuk kuota akun ini." });
      return;
    }

    const quantity = Number(slotForm.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      setSlotForm({ ...slotForm, error: "Jumlah kuota akun harus berupa angka bulat minimal 1." });
      return;
    }
    const creatable = creatableSlotCount(account);
    if (quantity > creatable) {
      setSlotForm({
        ...slotForm,
        error: `Jumlah melebihi headroom pembuatan akun (${creatable} kuota).`,
      });
      return;
    }

    setSubmitting(true);
    setSlotForm({ ...slotForm, error: "" });
    try {
      if (DEMO_MODE) {
        setAccounts((current) =>
          current.map((item) =>
            item.id === account.id
              ? {
                  ...item,
                  totalSlots: item.totalSlots + quantity,
                  availableSlots: item.availableSlots + quantity,
                  remainingSlots: item.remainingSlots,
                  sellableSlots: Math.max(sellableSlotCount(item) + quantity, 0),
                  creatableSlots: Math.max(creatableSlotCount(item) - quantity, 0),
                  canCreateSlots: creatableSlotCount(item) - quantity > 0,
                  hasSlots: true,
                }
              : item,
          ),
        );
      } else {
        await adminApi.createInventorySlots({
          product_price_id: slotForm.priceId,
          quantity,
          inventory_account_id: account.id,
        });
      }
      setNotice(`${quantity} kuota akun ditambahkan ke akun "${account.label}".`);
      setSlotForm(null);
      await refreshAccounts();
      if (detailId === account.id) await loadDetail(account.id, true);
    } catch (error) {
      setSlotForm({ ...slotForm, error: describeAccountError(error, "slot") });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !DEMO_MODE && !loadError) {
    return <DashboardTableSkeleton columns={8} hasMetricCards metricCardCount={4} toolbarFilters={2} headerActionCount={2} label="Memuat akun inventaris…" />;
  }

  if (loadError && !DEMO_MODE) {
    return (
      <div className="dashboard-page" style={{ display: "grid", placeItems: "center", minHeight: "50vh" }}>
        <div className="card" style={{ padding: 40, textAlign: "center", maxWidth: 420 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Tidak dapat memuat akun</h2>
          <p className="muted" style={{ margin: "0 0 16px", fontSize: 13 }}>
            {loadError}
          </p>
          <button
            className="button button-primary button-sm"
            type="button"
            onClick={() => window.location.reload()}
            style={{ minWidth: 160 }}
          >
            Coba lagi
          </button>
        </div>
      </div>
    );
  }

  const detailAccount = detail.account;
  const detailProduct = detailAccount ? products.find((product) => product.id === detailAccount.productId) : null;
  const formProduct = form ? products.find((product) => product.id === form.productId) : null;
  const slotAccount = slotForm ? accounts.find((account) => account.id === slotForm.accountId) : null;
  const users = detail.slots.filter((slot) => slot.name || slot.email || slot.orderNumber);
  const history = detailAccount ? historyFor(detailAccount, detail.slots) : [];

  return (
    <div className="dashboard-page">
      <PageHeader
        title="Manajemen akun"
        description="Lihat akun yang dijual, pengguna tertaut, masa aktif, kapasitas siap jual, headroom pembuatan slot, dan kode OTP."
        actions={
          <button className="button button-primary button-sm" type="button" onClick={openCreateForm}>
            <Plus size={13} /> Tambah akun
          </button>
        }
      />

      <section className="metric-grid">
        <MetricCard
          label="Akun terdaftar"
          value={DEMO_MODE ? String(accounts.length) : String(accounts.length)}
          change={`${accounts.filter((account) => account.status === "active").length} aktif`}
          icon={<UserRound size={14} />}
        />
        <MetricCard
          label="Pengguna tertaut"
          value={String(metrics.linkedUsers)}
          change="Pengguna unik dengan kuota akun"
        />
        <MetricCard
          label="OTP siap"
          value={String(metrics.otpReady)}
          change={`${accounts.length - metrics.otpReady} akun belum dikonfigurasi`}
          icon={<KeyRound size={14} />}
        />
        <MetricCard
          label="Perlu perhatian"
          value={String(metrics.needsReview + metrics.expiring)}
          change={`${metrics.needsReview} perlu review · ${metrics.expiring} segera berakhir`}
          icon={<AlertTriangle size={14} />}
        />
      </section>

      {notice && (
        <div className="notice success" role="status">
          {notice}
        </div>
      )}
      {actionError && (
        <div className="notice" role="alert" style={{ color: "var(--danger)" }}>
          {actionError}
        </div>
      )}

      {form && (
        <Modal
          title={form.mode === "create" ? "Tambah akun" : `Edit akun — ${form.label || "akun"}`}
          description="Email dan kata sandi disimpan terpisah. Password tidak pernah ditampilkan kembali."
          size="lg"
          onClose={closeForm}
          footer={
            <>
              <button className="button button-secondary" type="button" onClick={closeForm} disabled={submitting}>
                Batal
              </button>
              <button className="button button-primary" type="submit" form="account-form" disabled={submitting}>
                {submitting && <Loader2 size={13} className="commerce-spin" aria-hidden="true" />}
                {submitting ? "Menyimpan…" : form.mode === "create" ? "Simpan akun" : "Simpan perubahan"}
              </button>
            </>
          }
        >
          <form
            id="account-form"
            onSubmit={submitAccount}
            aria-label={form.mode === "create" ? "Form tambah akun" : "Form edit akun"}
          >
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="account-product">Produk</label>
                {form.mode === "create" ? (
                  <SearchableSelect
                    inputId="account-product"
                    ariaLabel="Produk"
                    value={form.productId}
                    onChange={(value) => {
                      const nextProduct = products.find((product) => product.id === value);
                      setForm({
                        ...form,
                        productId: value,
                        initialPriceId: nextProduct?.prices[0]?.id ?? "",
                      });
                    }}
                    placeholder="Pilih produk"
                    required
                    options={products.map((product) => ({ value: product.id, label: product.name }))}
                  />
                ) : (
                  <input
                    className="input"
                    id="account-product"
                    value={productOptions.find((product) => product.id === form.productId)?.name ?? "Produk akun"}
                    readOnly
                    aria-readonly="true"
                  />
                )}
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Produk akun tidak dapat diganti setelah dibuat.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="account-label">Label akun</label>
                <input
                  className="input"
                  id="account-label"
                  value={form.label}
                  onChange={(event) => setForm({ ...form, label: event.target.value })}
                  placeholder="Contoh: Akun utama keluarga"
                  maxLength={120}
                  required
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="account-email">Email akun</label>
                <input
                  className="input"
                  id="account-email"
                  name="account_email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={form.accountEmail}
                  onChange={(event) => setForm({ ...form, accountEmail: event.target.value })}
                  placeholder="akun@example.com"
                  required={form.mode === "create"}
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Email login akun yang dibagikan. Bukan secret, aman ditampilkan saat edit.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="account-password">Kata sandi akun</label>
                <input
                  className="input"
                  id="account-password"
                  name="account_password"
                  type="password"
                  autoComplete="new-password"
                  value={form.accountPassword}
                  onChange={(event) => setForm({ ...form, accountPassword: event.target.value })}
                  placeholder={form.mode === "create" ? "Wajib diisi" : "Kosongkan bila tidak diganti"}
                  required={form.mode === "create"}
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Write-only. Kosongkan saat edit agar kata sandi lama dipertahankan.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="account-mailbox-password">App password Gmail untuk OTP</label>
                <input
                  className="input"
                  id="account-mailbox-password"
                  name="mailbox_app_password"
                  type="password"
                  autoComplete="new-password"
                  value={form.mailboxAppPassword}
                  onChange={(event) => setForm({ ...form, mailboxAppPassword: event.target.value })}
                  placeholder="Opsional, 16 karakter"
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Buat App Password Google setelah 2FA aktif. Backend memakainya untuk membaca OTP langsung dari mailbox akun.
                  Tanpa app password, sistem memakai mailbox pusat.
                  {form.mode === "edit" && form.accountId && accounts.find((item) => item.id === form.accountId)?.mailboxAppPasswordConfigured
                    ? " App password sudah tersimpan; isi hanya bila ingin mengganti."
                    : ""}
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="account-imap-host">Host IMAP</label>
                <input
                  className="input"
                  id="account-imap-host"
                  value="imap.gmail.com:993 (hanya Gmail yang didukung)"
                  readOnly
                  aria-readonly="true"
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Host dikunci oleh backend. Hanya mailbox Gmail pada port 993 yang didukung.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="account-status">Status akun</label>
                <SearchableSelect
                  inputId="account-status"
                  ariaLabel="Status akun"
                  value={form.status}
                  onChange={(value) => setForm({ ...form, status: value as AccountStatus })}
                  options={STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="account-sharing-limit">Limit sharing</label>
                <input
                  className="input"
                  id="account-sharing-limit"
                  type="number"
                  min="1"
                  max="5"
                  value={form.sharingLimit}
                  onChange={(event) => setForm({ ...form, sharingLimit: event.target.value })}
                  required
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>Satu akun maksimal untuk 5 pengguna.</p>
              </div>

              {form.mode === "create" && (
                <>
                  <div className="field">
                    <label className="label" htmlFor="account-initial-slots">Slot awal siap jual</label>
                    <input
                      className="input"
                      id="account-initial-slots"
                      type="number"
                      min="0"
                      max={form.sharingLimit || 1}
                      value={form.initialSlots}
                      onChange={(event) => {
                        const nextSlots = event.target.value;
                        setForm({
                          ...form,
                          initialSlots: nextSlots,
                          initialPriceId:
                            Number(nextSlots) > 0 && !form.initialPriceId
                              ? formProduct?.prices[0]?.id ?? ""
                              : form.initialPriceId,
                        });
                      }}
                    />
                    <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                      Opsional. Buat slot langsung saat akun dibuat agar tidak terjebak dua langkah.
                    </p>
                  </div>

                  {Number(form.initialSlots || 0) > 0 && (
                    <div className="field">
                      <label className="label" htmlFor="account-initial-price">Paket slot awal</label>
                      <SearchableSelect
                        inputId="account-initial-price"
                        ariaLabel="Paket slot awal"
                        value={form.initialPriceId}
                        onChange={(value) => setForm({ ...form, initialPriceId: value })}
                        placeholder="Pilih paket"
                        required
                        options={(formProduct?.prices ?? []).map((price) => ({ value: price.id, label: price.label }))}
                      />
                      <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                        Slot awal akan memakai paket ini. Bila produk belum punya paket aktif, kosongkan slot awal.
                      </p>
                    </div>
                  )}
                </>
              )}

              <div className="field">
                <label className="label" htmlFor="account-expiry">Kedaluwarsa akun</label>
                <input
                  className="input"
                  id="account-expiry"
                  type="date"
                  value={form.expires}
                  onChange={(event) => setForm({ ...form, expires: event.target.value })}
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Opsional. Tanggal yang sudah tersimpan tidak dapat dihapus dari formulir ini.
                </p>
              </div>

              <div className="field">
                <label className="label" htmlFor="account-otp-secret">
                  {form.mode === "create" ? "Secret TOTP (opsional)" : "Secret TOTP baru (opsional)"}
                </label>
                <input
                  className="input"
                  id="account-otp-secret"
                  type="password"
                  value={form.otpSecret}
                  onChange={(event) => setForm({ ...form, otpSecret: event.target.value, clearOtp: false })}
                  placeholder="Base32 TOTP, mis. JBSWY3DPEHPK3PXP"
                  autoComplete="new-password"
                  disabled={form.clearOtp}
                />
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                  Secret hanya untuk ditulis dan tidak pernah ditampilkan kembali.
                </p>
                {form.mode === "edit" && accounts.find((item) => item.id === form.accountId)?.otpConfigured && (
                  <label className="muted" style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={form.clearOtp}
                      onChange={(event) => setForm({ ...form, clearOtp: event.target.checked, otpSecret: "" })}
                    />
                    Hapus secret TOTP yang tersimpan
                  </label>
                )}
              </div>

              {form.mode === "edit" && form.accountId && (() => {
                const current = accounts.find((item) => item.id === form.accountId);
                if (!current) return null;
                const badge = otpInboxBadge(current);
                return (
                  <div className="notice field-full" role="status">
                    <strong>Status OTP Gmail saat ini: {badge.label}.</strong> {badge.detail}
                  </div>
                );
              })()}

              {formError && (
                <p className="field field-full" role="alert" style={{ color: "var(--danger)", fontSize: 11, margin: 0 }}>
                  {formError}
                </p>
              )}
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title="Konfirmasi hapus akun"
          description={`Akun “${deleteTarget.account.label}” akan dihapus permanen.`}
          size="sm"
          role="alertdialog"
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <button className="button button-secondary" type="button" onClick={() => setDeleteTarget(null)} disabled={submitting}>
                Batal
              </button>
              <button
                className="button button-danger"
                type="button"
                onClick={confirmDelete}
                disabled={submitting}
              >
                {submitting && <Loader2 size={13} className="commerce-spin" aria-hidden="true" />}
                {submitting ? "Menghapus…" : "Ya, hapus akun"}
              </button>
            </>
          }
        >
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            Akun yang masih memiliki kuota akun terpakai, dipesan, atau tertaut pesanan akan ditolak server (409).
            Tindakan ini tidak dapat dibatalkan.
          </p>
          {deleteTarget.error && (
            <p role="alert" style={{ margin: "12px 0 0", color: "var(--danger)", fontSize: 11 }}>
              {deleteTarget.error}
            </p>
          )}
        </Modal>
      )}

      {otp && (
        <Modal
          title={`Kode OTP — ${otp.label}`}
          size="sm"
          onClose={() => setOtp(null)}
          footer={
            <button className="button button-secondary" type="button" onClick={() => setOtp(null)}>
              Tutup
            </button>
          }
        >
          {otp.loading ? (
            <p className="muted" style={{ margin: 0, fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
              <Loader2 size={12} className="commerce-spin" aria-hidden="true" /> Membuat kode OTP…
            </p>
          ) : otp.error ? (
            <div>
              <p role="alert" style={{ margin: "0 0 12px", color: "var(--danger)", fontSize: 12 }}>
                {otp.error}
              </p>
              <button
                className="button button-secondary button-sm"
                type="button"
                onClick={() => {
                  const account = accounts.find((item) => item.id === otp.accountId);
                  if (account) void requestOtp(account);
                }}
              >
                Coba lagi
              </button>
            </div>
          ) : (
            <div>
              <p
                className="tabular"
                aria-live="polite"
                style={{ margin: "0 0 8px", fontSize: 32, fontWeight: 700, letterSpacing: "0.24em" }}
              >
                {otp.code}
              </p>
              <p className="muted" style={{ margin: "0 0 12px", fontSize: 12 }}>
                {otp.remaining > 0 ? `Berlaku ${otp.remaining} detik` : "Kode kedaluwarsa"} · periode {otp.period} detik
              </p>
              <button
                className="button button-secondary button-sm"
                type="button"
                onClick={() => {
                  const account = accounts.find((item) => item.id === otp.accountId);
                  if (account) void requestOtp(account);
                }}
              >
                {otp.remaining > 0 ? "Buat ulang kode" : "Buat kode baru"}
              </button>
            </div>
          )}
          <p className="muted" style={{ margin: "12px 0 0", fontSize: 10 }}>
            Kode hanya ditampilkan di sini. Secret TOTP tidak pernah dikirim ke browser.
          </p>
        </Modal>
      )}

      {slotForm && (
        <Modal
          title={`Tambah slot — ${slotForm.label}`}
          size="sm"
          onClose={() => setSlotForm(null)}
          footer={
            <>
              <button className="button button-secondary" type="button" onClick={() => setSlotForm(null)} disabled={submitting}>
                Batal
              </button>
              <button
                className="button button-primary"
                type="submit"
                form="slot-form"
                disabled={submitting || !slotAccount || !canCreateSlots(slotAccount)}
              >
                {submitting && <Loader2 size={13} className="commerce-spin" aria-hidden="true" />}
                {submitting ? "Menyimpan…" : "Simpan slot"}
              </button>
            </>
          }
        >
          <form id="slot-form" onSubmit={submitSlot} aria-label={`Form tambah slot ${slotForm.label}`}>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="slot-price">Paket</label>
                <SearchableSelect
                  inputId="slot-price"
                  ariaLabel="Paket"
                  value={slotForm.priceId}
                  onChange={(value) => setSlotForm({ ...slotForm, priceId: value, error: "" })}
                  placeholder="Pilih paket"
                  required
                  options={(detailProduct?.prices ?? products.find((product) => product.id === slotAccount?.productId)?.prices ?? []).map(
                    (price) => ({ value: price.id, label: price.label }),
                  )}
                />
                {slotAccount && creatableSlotCount(slotAccount) === 0 && (
                  <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                    Headroom pembuatan akun ini 0. Naikkan limit sharing terlebih dahulu.
                  </p>
                )}
              </div>
              <div className="field">
                <label className="label" htmlFor="slot-quantity">Jumlah slot</label>
                <input
                  className="input"
                  id="slot-quantity"
                  type="number"
                  min="1"
                  max={slotAccount ? Math.max(creatableSlotCount(slotAccount), 1) : 1}
                  value={slotForm.quantity}
                  onChange={(event) => setSlotForm({ ...slotForm, quantity: event.target.value, error: "" })}
                  required
                />
                {slotAccount && (
                  <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                    Headroom pembuatan: {creatableSlotCount(slotAccount)} kuota dari limit {slotAccount.sharingLimit}.
                  </p>
                )}
              </div>
              {slotForm.error && (
                <p className="field field-full" role="alert" style={{ color: "var(--danger)", fontSize: 11, margin: 0 }}>
                  {slotForm.error}
                </p>
              )}
            </div>
          </form>
        </Modal>
      )}

      <div className="toolbar">
        <div className="input-wrap">
          <Search size={14} />
          <input
            className="input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari produk, label akun, atau status…"
            aria-label="Cari akun"
          />
        </div>
        <SearchableSelect
          className="toolbar-select"
          ariaLabel="Filter status akun"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "Semua status" },
            ...STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
          ]}
        />
        <SearchableSelect
          className="toolbar-select toolbar-select-wide"
          ariaLabel="Filter produk akun"
          value={productFilter}
          onChange={setProductFilter}
          options={[
            { value: "all", label: "Semua produk" },
            ...productOptions.map((product) => ({ value: product.id, label: product.name })),
          ]}
        />
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 10 }}>
        Status OTP Gmail: <strong>Siap</strong> berarti OTP dibaca langsung dari mailbox akun;{" "}
        <strong>Mailbox pusat</strong> memakai mailbox pusat; <strong>Belum siap</strong> berarti belum ada inbox OTP.
      </p>

      <section className="card table-panel">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Produk</th>
                <th>Akun</th>
                <th>Status</th>
                <th>Masa aktif</th>
                <th>Sharing</th>
                <th>Pengguna</th>
                <th>OTP Gmail</th>
                <th aria-label="Aksi" />
              </tr>
            </thead>
            <tbody>
              {visibleAccounts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="muted" style={{ textAlign: "center" }}>
                    {accounts.length === 0
                      ? "Belum ada akun. Tambahkan akun untuk mulai menjual akses."
                      : "Tidak ada akun yang cocok dengan filter atau pencarian."}
                  </td>
                </tr>
              ) : (
                visibleAccounts.map((account) => (
                  <tr key={account.id}>
                    <td className="table-primary">{account.productName}</td>
                    <td>
                      <div>{account.label}</div>
                      {account.needsReview && (
                        <span className="badge badge-dot status-warning" style={{ marginTop: 4 }}>
                          Perlu review
                        </span>
                      )}
                      {(() => {
                        const badge = slotStatusBadge(account);
                        if (!badge) return null;
                        return (
                          <span className={`badge badge-dot ${badge.tone}`} style={{ marginTop: 4 }}>
                            {badge.label}
                          </span>
                        );
                      })()}
                    </td>
                    <td><StatusBadge status={account.status} /></td>
                    <td>
                      <div>{formatDate(account.expiresAt)}</div>
                      <span
                        className="muted"
                        style={{ color: account.daysRemaining !== null && account.daysRemaining <= 7 ? "var(--danger)" : undefined }}
                      >
                        {daysLabel(account.daysRemaining)}
                      </span>
                    </td>
                    <td>
                      <span className="tabular">{account.usedSlots}/{account.sharingLimit}</span>
                      <span className="muted"> · {slotCapacityLabel(account)}</span>
                      <div
                        className="inventory-bar"
                        role="progressbar"
                        aria-label={`${account.usedSlots} dari ${account.sharingLimit} kuota akun terpakai`}
                        aria-valuenow={account.usedSlots}
                        aria-valuemin={0}
                        aria-valuemax={account.sharingLimit}
                        style={{ marginTop: 5 }}
                      >
                        <span
                          style={{
                            width: `${Math.min(
                              account.sharingLimit > 0 ? (account.usedSlots / account.sharingLimit) * 100 : 0,
                              100,
                            )}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td className="tabular">{account.assignedUsers}</td>
                    <td>
                      {(() => {
                        const inbox = otpInboxBadge(account);
                        return (
                          <span className={`badge badge-dot ${inbox.tone}`} title={inbox.detail}>
                            {inbox.label}
                          </span>
                        );
                      })()}
                    </td>
                    <td>
                      <div className="table-actions">
                        {isLowSlot(account) && canCreateSlots(account) && (
                          <button
                            className="button button-primary button-sm"
                            type="button"
                            onClick={() => openSlotForm(account)}
                            title="Buat slot agar akun bisa dijual"
                            aria-label={`Buat slot untuk ${account.label}`}
                          >
                            <Plus size={12} /> Tambah slot
                          </button>
                        )}
                        <button
                          className="table-action"
                          type="button"
                          onClick={() => openDetail(account)}
                          title="Lihat detail akun"
                          aria-label={`Lihat detail akun ${account.label}`}
                          aria-expanded={detailId === account.id}
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          className="table-action"
                          type="button"
                          onClick={() => void requestOtp(account)}
                          title="Buat kode OTP"
                          aria-label={`Buat OTP ${account.label}`}
                        >
                          <KeyRound size={13} />
                        </button>
                        <button
                          className="table-action"
                          type="button"
                          onClick={() => openEditForm(account)}
                          title="Edit akun"
                          aria-label={`Edit akun ${account.label}`}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          className="table-action"
                          type="button"
                          onClick={() => setDeleteTarget({ account, error: null })}
                          title="Hapus akun"
                          aria-label={`Hapus akun ${account.label}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {detailId && (
        <Modal
          title={`Detail akun — ${detailAccount?.label ?? "memuat…"}`}
          description="Informasi akun inventaris, kuota slot, dan riwayat pemakaian."
          onClose={closeDetail}
          size="lg"
        >
          <div aria-live="polite">
            <div className="table-actions" style={{ justifyContent: "flex-end", marginBottom: 14 }}>
              {detailAccount && (
                <>
                  <button
                    className={`button ${hasSellableSlots(detailAccount) ? "button-secondary" : "button-primary"} button-sm`}
                    type="button"
                    onClick={() => openSlotForm(detailAccount)}
                    disabled={!canCreateSlots(detailAccount)}
                    title={
                      detailAccount.needsReview
                        ? "Akun perlu review: turunkan limit sharing ke 5 atau kurang sebelum menambah slot."
                        : creatableSlotCount(detailAccount) === 0
                          ? "Kapasitas akun sudah penuh."
                          : !hasSellableSlots(detailAccount)
                            ? "Akun belum punya slot siap jual. Buat slot sekarang."
                            : undefined
                    }
                    aria-label={`Tambah slot akun ke ${detailAccount.label}`}
                  >
                    <Plus size={12} /> Tambah slot
                  </button>
                  <button
                    className="button button-secondary button-sm"
                    type="button"
                    onClick={() => openEditForm(detailAccount)}
                  >
                    <Pencil size={12} /> Edit
                  </button>
                </>
              )}
            </div>

          {detail.loading ? (
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>Memuat detail akun…</p>
          ) : detail.error ? (
            <p role="alert" style={{ margin: 0, color: "var(--danger)", fontSize: 12 }}>{detail.error}</p>
          ) : detailAccount ? (
            <>
              <div className="form-grid" style={{ marginBottom: 18 }}>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>Produk</div>
                  <div className="table-primary">{detailAccount.productName}</div>
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>Status akun</div>
                  <StatusBadge status={detailAccount.status} />
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>Masa aktif akun</div>
                  <div>{formatDate(detailAccount.expiresAt)}</div>
                  <span className="muted">{daysLabel(detailAccount.daysRemaining)}</span>
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>Pemakaian sharing</div>
                  <div className="tabular">
                    {detailAccount.usedSlots}/{detailAccount.sharingLimit} kuota akun
                  </div>
                  <span className="muted">
                    {detailAccount.assignedUsers} pengguna · {slotCapacityLabel(detailAccount)}
                  </span>
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>Email akun</div>
                  <div className="table-primary">{detailAccount.accountEmail ?? "—"}</div>
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>OTP Gmail</div>
                  {(() => {
                    const inbox = otpInboxBadge(detailAccount);
                    return (
                      <>
                        <span className={`badge badge-dot ${inbox.tone}`}>{inbox.label}</span>
                        <div className="muted" style={{ fontSize: 10 }}>{inbox.detail}</div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {detailAccount.needsReview && (
                <div className="notice" role="alert" style={{ marginBottom: 18, color: "var(--danger)" }}>
                  Akun ini melebihi batas lima pengguna dari aturan lama. Kuota akun yang sudah terjual tetap aman,
                  tetapi penambahan kuota akun dinonaktifkan sampai limit sharing diturunkan ke 5 atau kurang.
                </div>
              )}

              {!hasSellableSlots(detailAccount) && (
                <div className="notice" role="status" style={{ marginBottom: 18 }}>
                  <strong>Akun ini belum siap jual.</strong>{" "}
                  {hasSlotRows(detailAccount)
                    ? "Semua slot sedang terpakai atau dipesan."
                    : "Belum ada slot pada akun ini."}{" "}
                  Buat slot terlebih dahulu agar pesanan bisa dilayani.
                </div>
              )}

              <div className="panel-header" style={{ marginBottom: 10 }}>
                <h3 className="panel-title">Pengguna tertaut</h3>
                <span className="muted" style={{ fontSize: 10 }}>
                  {detailAccount.assignedUsers} user unik
                </span>
              </div>
              {users.length === 0 ? (
                <p className="muted" style={{ margin: "0 0 18px", fontSize: 11 }}>
                  Belum ada pengguna yang memakai akun ini.
                </p>
              ) : (
                <div className="table-scroll" style={{ marginBottom: 18 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Nama</th>
                        <th>Email</th>
                        <th>Pesanan</th>
                        <th>Status bayar</th>
                        <th>Masa akses</th>
                        <th>Sisa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((slot) => (
                        <tr key={slot.id}>
                          <td className="table-primary">{slot.name ?? "—"}</td>
                          <td>{slot.email ?? "—"}</td>
                          <td>
                            {slot.orderId && slot.orderNumber ? (
                              <a href={`/dashboard/orders/${slot.orderId}`}>{slot.orderNumber}</a>
                            ) : (
                              slot.orderNumber ?? "—"
                            )}
                          </td>
                          <td><StatusBadge status={paymentLabel(slot.paymentStatus)} /></td>
                          <td>{slot.accessExpiresAt ? formatDate(slot.accessExpiresAt) : "—"}</td>
                          <td>{slot.activatedAt ? daysLabel(slot.daysRemaining) : "Belum aktif"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="panel-header" style={{ marginBottom: 10 }}>
                <h3 className="panel-title">Daftar kuota akun</h3>
                <span className="muted" style={{ fontSize: 10 }}>{detail.slots.length} kuota</span>
              </div>
              {detail.slots.length === 0 ? (
                <p className="muted" style={{ margin: "0 0 18px", fontSize: 11 }}>Belum ada kuota pada akun ini.</p>
              ) : (
                <div className="table-scroll" style={{ marginBottom: 18 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Paket</th>
                        <th>Status</th>
                        <th>Pesanan</th>
                        <th>Aktif sejak</th>
                        <th>Akses berakhir</th>
                        <th>Sisa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.slots.map((slot) => (
                        <tr key={slot.id}>
                          <td>
                            {detailProduct?.prices.find((price) => price.id === slot.productPriceId)?.label ??
                              slot.productPriceId}
                          </td>
                          <td><StatusBadge status={slot.status} /></td>
                          <td>{slot.orderNumber ?? "—"}</td>
                          <td>{formatDateTime(slot.activatedAt)}</td>
                          <td>{slot.accessExpiresAt ? formatDate(slot.accessExpiresAt) : "—"}</td>
                          <td>{slot.activatedAt ? daysLabel(slot.daysRemaining) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="panel-header" style={{ marginBottom: 10 }}>
                <h3 className="panel-title">Riwayat kuota akun</h3>
                <span className="muted" style={{ fontSize: 10 }}>Ditinjau dari data kuota akun dan pesanan</span>
              </div>
              {history.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: 11 }}>Belum ada riwayat untuk akun ini.</p>
              ) : (
                <div className="activity-list">
                  {history.map((row) => (
                    <div key={row.key} className="activity-row">
                      <span className="activity-dot" aria-hidden="true" />
                      <div>
                        <div className="table-primary">{row.title}</div>
                        <div className="muted">{row.detail}</div>
                      </div>
                      <span className="muted">{formatDateTime(row.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
          </div>
        </Modal>
      )}

      {!loading && !loadError && accounts.length === 0 && !form && (
        <section
          className="card panel"
          style={{ display: "grid", placeItems: "center", gap: 8, padding: 36, textAlign: "center" }}
        >
          <UserRound size={24} />
          <h2 className="panel-title">Belum ada akun</h2>
          <p className="muted" style={{ margin: 0, fontSize: 11 }}>
            Tambahkan akun inventaris pertama agar pelanggan bisa membeli akses.
          </p>
          <button className="button button-primary button-sm" type="button" onClick={openCreateForm}>
            <Plus size={12} /> Tambah akun
          </button>
        </section>
      )}

      {detailId && (
        <p className="muted" style={{ margin: 0, fontSize: 10 }}>
          <ClipboardList size={11} /> Data akun tidak pernah memuat kredensial atau secret OTP.
        </p>
      )}
    </div>
  );
}
