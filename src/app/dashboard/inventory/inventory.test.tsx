import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chooseSearchableOption, searchableSelectedText } from "@/test/searchable-select";

const {
  bootstrapAuthMock,
  listProductsMock,
  listAccountsMock,
  listSlotsMock,
  createAccountMock,
  updateAccountMock,
  createSlotsMock,
} = vi.hoisted(() => ({
  bootstrapAuthMock: vi.fn(),
  listProductsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  listSlotsMock: vi.fn(),
  createAccountMock: vi.fn(),
  updateAccountMock: vi.fn(),
  createSlotsMock: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    DEMO_MODE: false,
    bootstrapAuth: bootstrapAuthMock,
    adminApi: {
      ...actual.adminApi,
      listProducts: listProductsMock,
      listInventoryAccounts: listAccountsMock,
      listInventorySlots: listSlotsMock,
      createInventoryAccount: createAccountMock,
      updateInventoryAccount: updateAccountMock,
      createInventorySlots: createSlotsMock,
    },
  };
});

import InventoryPage from "./page";
import { ApiError } from "@/lib/api";

const PRODUCT = {
  id: "prd-1",
  name: "Netflix Premium",
  slug: "netflix-premium",
  description: "Streaming 4K",
  prices: [
    { id: "price-1", amount: 186_000, active: true, duration_name: "1 Bulan", duration_days: 30 },
    { id: "price-2", amount: 1_900_000, active: true, duration_name: "12 Bulan", duration_days: 365 },
  ],
};

const ACCOUNT = {
  id: "acc-1",
  product_id: "prd-1",
  product: PRODUCT,
  label: "Akun utama",
  account_email: "akun@necly.id",
  status: "active",
  sharing_limit: 5,
  expires_at: "2026-12-31T00:00:00Z",
  total_slots: 3,
  available_slots: 1,
  used_slots: 2,
  remaining_slots: 2,
  sellable: true,
};

const SECOND_ACCOUNT = {
  ...ACCOUNT,
  id: "acc-2",
  label: "Akun cadangan",
  sharing_limit: 2,
  total_slots: 2,
  available_slots: 2,
  used_slots: 0,
  remaining_slots: 0,
};

const SLOT = {
  id: "slot-1",
  inventory_account_id: "acc-1",
  product_price_id: "price-1",
  status: "reserved",
  order_id: "0192f0b0-0000-0000-0000-000000000001",
  order_number: "ORD-001",
  reserved_name: "Budi Pelanggan",
  reserved_email: "budi@example.test",
  reserved_until: "2026-11-01T00:00:00Z",
  created_at: "2026-10-01T10:00:00Z",
};

function mockAccounts(accounts: unknown[] = [ACCOUNT, SECOND_ACCOUNT]) {
  listAccountsMock.mockResolvedValue({ accounts, page: 1, per_page: 100, total: accounts.length });
}

describe("Halaman Inventaris akun", () => {
  beforeEach(() => {
    bootstrapAuthMock.mockReset().mockResolvedValue({ id: "admin-1", role: "admin" });
    listProductsMock.mockReset().mockResolvedValue({ products: [PRODUCT], page: 1, per_page: 100, total: 1 });
    listAccountsMock.mockReset();
    mockAccounts();
    listSlotsMock.mockReset().mockResolvedValue({ slots: [SLOT], page: 1, per_page: 100, total: 1 });
    createAccountMock.mockReset().mockResolvedValue({ ...ACCOUNT, id: "acc-new" });
    updateAccountMock.mockReset().mockImplementation((id: string, data: Record<string, unknown>) =>
      Promise.resolve({ ...ACCOUNT, id, ...data }),
    );
    createSlotsMock.mockReset().mockImplementation((data: { quantity: number; inventory_account_id: string }) =>
      Promise.resolve({ created: data.quantity, inventory_account_id: data.inventory_account_id }),
    );
  });

  it("menampilkan akun per produk dengan status, expiry, limit sharing, dan kapasitas akses", async () => {
    render(<InventoryPage />);

    await screen.findByText("Akun utama");
    const row = screen.getByText("Akun utama").closest("tr");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("Netflix Premium")).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText("akun@necly.id")).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText("Aktif")).toBeInTheDocument();
    expect(row?.textContent).toContain("2 / 3");
    expect(row?.textContent).toContain("1 tersedia");
    expect(row?.textContent).toContain("5");

    // Akun kedua berkapasitas penuh tetap tampil; metrik total berasal dari API.
    expect(screen.getByText("Akun cadangan")).toBeInTheDocument();
    expect(screen.getByText("Akses tersedia").closest("article")?.textContent).toContain("3");
  });

  it("menampilkan assignment order dan pengguna secara read-only saat diminta", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Lihat assignment Akun utama" }));

    await waitFor(() => expect(listSlotsMock).toHaveBeenCalledWith("acc-1", { page: 1, per_page: 100 }));
    await screen.findByText("ORD-001");
    expect(screen.getByText("Budi Pelanggan")).toBeInTheDocument();
    expect(screen.getByText("Netflix Premium · 1 Bulan")).toBeInTheDocument();
    expect(screen.getByText("Direservasi")).toBeInTheDocument();
  });

  it("mengedit label/status/limit dengan konfirmasi dan tidak pernah menampilkan kredensial", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Kelola akun Akun utama" }));
    expect(screen.getByLabelText("Email akun")).toHaveValue("akun@necly.id");
    expect(screen.getByLabelText("Kata sandi baru (opsional)")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Label akun"), { target: { value: "Akun cadangan baru" } });
    chooseSearchableOption("Status akun", "Nonaktif");
    fireEvent.change(screen.getByLabelText("Limit sharing"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    // Klik pertama hanya meminta konfirmasi; belum ada PATCH.
    expect(updateAccountMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Konfirmasi perubahan akun Akun utama/)).toBeInTheDocument();
    expect(screen.getByText(/status Aktif → Nonaktif/)).toBeInTheDocument();
    expect(screen.getByText(/limit sharing 5 → 4/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ya, terapkan perubahan" }));

    await waitFor(() =>
      expect(updateAccountMock).toHaveBeenCalledWith("acc-1", {
        label: "Akun cadangan baru",
        status: "inactive",
        sharing_limit: 4,
      }),
    );
    await screen.findByText(/Akun "Akun cadangan baru" diperbarui/);
    expect(updateAccountMock.mock.calls[0]?.[1]).not.toHaveProperty("account_password");
    expect(screen.queryByDisplayValue(/rahasia/i)).not.toBeInTheDocument();
  });

  it("mengirim kredensial baru hanya bila field diisi", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Kelola akun Akun utama" }));
    fireEvent.change(screen.getByLabelText("Email akun"), { target: { value: "email-baru@necly.id" } });
    fireEvent.change(screen.getByLabelText("Kata sandi baru (opsional)"), {
      target: { value: "kata-sandi-baru" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));
    expect(screen.getByText(/email akun → email-baru@necly.id/)).toBeInTheDocument();
    expect(screen.getByText(/kata sandi diganti/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ya, terapkan perubahan" }));

    await waitFor(() =>
      expect(updateAccountMock).toHaveBeenCalledWith("acc-1", {
        account_email: "email-baru@necly.id",
        account_password: "kata-sandi-baru",
      }),
    );
  });

  it("menampilkan ajakan tambah slot saat akun belum punya slot akun", async () => {
    mockAccounts([{ ...ACCOUNT, total_slots: 0, available_slots: 0, used_slots: 0, remaining_slots: 5 }]);
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    expect(screen.getByRole("columnheader", { name: "Kapasitas slot" })).toBeInTheDocument();
    const row = screen.getByText("Akun utama").closest("tr");
    expect(within(row as HTMLElement).getByText("Belum ada slot (5 bisa dibuat)")).toBeInTheDocument();
    const cta = within(row as HTMLElement).getByRole("button", { name: "Tambah slot ke Akun utama" });
    expect(cta).toHaveTextContent("Tambah slot");

    fireEvent.click(cta);
    expect(searchableSelectedText("Paket")).toBe("1 Bulan");
  });

  it("menambah slot pada akun yang dipilih dan meneruskan inventory_account_id", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Tambah slot ke Akun utama" }));
    expect(searchableSelectedText("Paket")).toBe("1 Bulan");

    fireEvent.change(screen.getByLabelText("Jumlah slot"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan slot" }));

    // Simpan slot hanya meminta konfirmasi; belum ada POST.
    expect(createSlotsMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Konfirmasi tambah slot: 2 slot pada akun "Akun utama"/)).toBeInTheDocument();
    expect(screen.getByText(/Sisa kapasitas yang bisa dibuat setelahnya: 0 slot/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ya, tambahkan slot" }));

    await waitFor(() =>
      expect(createSlotsMock).toHaveBeenCalledTimes(1),
    );
    expect(createSlotsMock).toHaveBeenCalledWith({
      product_price_id: "price-1",
      quantity: 2,
      inventory_account_id: "acc-1",
    });
    await screen.findByText(/2 slot ditambahkan ke akun "Akun utama"/);
  });

  it("menolak jumlah slot yang melebihi sisa kapasitas tanpa memanggil API", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Tambah slot ke Akun utama" }));
    fireEvent.change(screen.getByLabelText("Jumlah slot"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan slot" }));

    expect(createSlotsMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Jumlah melebihi kapasitas akun\. Kapasitas bisa dibuat Akun utama: 2 slot/)).toBeInTheDocument();
  });

  it("menampilkan error 409 sharing_limit_exceeded secara jelas", async () => {
    createSlotsMock.mockRejectedValueOnce(
      new ApiError("kapasitas penuh", 409, { error: "akun penuh", code: "sharing_limit_exceeded" }),
    );

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Tambah slot ke Akun utama" }));
    fireEvent.change(screen.getByLabelText("Jumlah slot"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan slot" }));
    expect(createSlotsMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ya, tambahkan slot" }));

    await screen.findByText(/Limit sharing tercapai/);
    expect(createSlotsMock).toHaveBeenCalledTimes(1);
  });

  it("menampilkan konfirmasi sebelum menonaktifkan akun", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Nonaktifkan akun Akun utama" }));
    expect(screen.getByText(/Konfirmasi: nonaktifkan akun Akun utama/)).toBeInTheDocument();
    expect(updateAccountMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Ya, nonaktifkan" }));
    await waitFor(() => expect(updateAccountMock).toHaveBeenCalledWith("acc-1", { status: "inactive" }));
    await screen.findByText(/Akun "Akun utama" dinonaktifkan/);
  });

  it("mewajibkan kata sandi saat email akun diubah", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Kelola akun Akun utama" }));
    fireEvent.change(screen.getByLabelText("Email akun"), { target: { value: "email-baru@necly.id" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    expect(await screen.findByText(/Kata sandi wajib diisi saat mengganti email/)).toBeInTheDocument();
    expect(updateAccountMock).not.toHaveBeenCalled();
  });

  it("membuat akun baru lalu mengosongkan kredensial setelah disimpan", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Tambah akun" }));
    fireEvent.change(screen.getByLabelText("Label akun"), { target: { value: "Akun baru" } });
    fireEvent.change(screen.getByLabelText("Email akun"), { target: { value: "akun-baru@necly.id" } });
    fireEvent.change(screen.getByLabelText("Kata sandi akun"), { target: { value: "kata-sandi" } });
    fireEvent.change(screen.getByLabelText("Limit sharing"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan akun" }));

    await waitFor(() =>
      expect(createAccountMock).toHaveBeenCalledWith({
        product_id: "prd-1",
        label: "Akun baru",
        account_email: "akun-baru@necly.id",
        account_password: "kata-sandi",
        sharing_limit: 8,
      }),
    );
    await screen.findByText(/Akun "Akun baru" dibuat/);
    expect(screen.queryByLabelText("Kata sandi akun")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("kata-sandi")).not.toBeInTheDocument();
  });

  it("membuat akun baru dengan slot awal sekaligus", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Tambah akun" }));
    fireEvent.change(screen.getByLabelText("Label akun"), { target: { value: "Akun siap pakai" } });
    fireEvent.change(screen.getByLabelText("Email akun"), { target: { value: "ready@necly.id" } });
    fireEvent.change(screen.getByLabelText("Kata sandi akun"), { target: { value: "secret123" } });
    fireEvent.change(screen.getByLabelText("Limit sharing"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Slot awal (opsional)"), { target: { value: "2" } });
    expect(screen.getByLabelText("Paket durasi slot awal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Simpan akun" }));

    await waitFor(() =>
      expect(createAccountMock).toHaveBeenCalledWith({
        product_id: "prd-1",
        label: "Akun siap pakai",
        account_email: "ready@necly.id",
        account_password: "secret123",
        sharing_limit: 5,
        initial_slots: 2,
        product_price_id: "price-1",
      }),
    );
    await screen.findByText(/Akun "Akun siap pakai" dibuat dengan 2 slot awal\./);
  });

  it("menerapkan status nonaktif pada akun baru lewat PATCH setelah create", async () => {
    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Tambah akun" }));
    fireEvent.change(screen.getByLabelText("Label akun"), { target: { value: "Akun nonaktif" } });
    fireEvent.change(screen.getByLabelText("Email akun"), { target: { value: "akun@necly.id" } });
    fireEvent.change(screen.getByLabelText("Kata sandi akun"), { target: { value: "sandi" } });
    chooseSearchableOption("Status akun", "Nonaktif");
    fireEvent.click(screen.getByRole("button", { name: "Simpan akun" }));

    await waitFor(() => expect(createAccountMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(updateAccountMock).toHaveBeenCalledWith("acc-new", { status: "inactive" }));
    expect(createAccountMock.mock.calls[0]?.[0]).not.toHaveProperty("status");
  });

  it("menampilkan jumlah total akun dan memuat halaman akun berikutnya", async () => {
    listAccountsMock
      .mockResolvedValueOnce({ accounts: [ACCOUNT], page: 1, per_page: 100, total: 150 })
      .mockResolvedValueOnce({ accounts: [SECOND_ACCOUNT], page: 2, per_page: 100, total: 150 });

    render(<InventoryPage />);

    await screen.findByText("Akun utama");
    expect(screen.getByText("Menampilkan 1 dari 150 akun")).toBeInTheDocument();
    expect(screen.queryByText("Akun cadangan")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Muat lebih banyak akun" }));

    await waitFor(() =>
      expect(listAccountsMock).toHaveBeenLastCalledWith({ page: 2, per_page: 100 }),
    );
    await screen.findByText("Akun cadangan");
    expect(screen.getByText("Menampilkan 2 dari 150 akun")).toBeInTheDocument();
  });

  it("menampilkan total assignment dan memuat slot berikutnya", async () => {
    const secondSlot = {
      ...SLOT,
      id: "slot-2",
      status: "used",
      order_number: "ORD-002",
      reserved_name: "Sari Pelanggan",
    };
    listSlotsMock
      .mockResolvedValueOnce({ slots: [SLOT], page: 1, per_page: 100, total: 2 })
      .mockResolvedValueOnce({ slots: [secondSlot], page: 2, per_page: 100, total: 2 });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    fireEvent.click(screen.getByRole("button", { name: "Lihat assignment Akun utama" }));
    await screen.findByText("ORD-001");
    expect(screen.getByText("Menampilkan 1 dari 2 akses.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Muat assignment berikutnya" }));

    await waitFor(() =>
      expect(listSlotsMock).toHaveBeenLastCalledWith("acc-1", { page: 2, per_page: 100 }),
    );
    await screen.findByText("ORD-002");
    expect(screen.getByText("Menampilkan 2 dari 2 akses.")).toBeInTheDocument();
  });

  it("menolak akses non-admin tanpa memuat data inventaris", async () => {
    bootstrapAuthMock.mockResolvedValueOnce({ id: "customer-1", role: "customer" });

    render(<InventoryPage />);

    await screen.findByText(/Akses ditolak: hanya admin/);
    expect(listAccountsMock).not.toHaveBeenCalled();
  });

  it("menampilkan error muat dan tombol coba lagi", async () => {
    listAccountsMock.mockRejectedValueOnce(new ApiError("server down", 500, { error: "server down" }));

    render(<InventoryPage />);

    await screen.findByText("Tidak dapat memuat inventaris");
    expect(screen.getByText(/Gagal memproses inventaris \(HTTP 500\): server down/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeInTheDocument();
  });

  it("mencari akun yang baru ada di halaman berikutnya dengan memuat sisa halaman", async () => {
    listAccountsMock
      .mockReset()
      .mockResolvedValueOnce({ accounts: [ACCOUNT], page: 1, per_page: 100, total: 150 })
      .mockResolvedValue({ accounts: [SECOND_ACCOUNT], page: 2, per_page: 100, total: 150 });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");
    expect(screen.queryByText("Akun cadangan")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Cari inventaris"), { target: { value: "cadangan" } });

    expect(await screen.findByText("Akun cadangan")).toBeInTheDocument();
    expect(listAccountsMock).toHaveBeenLastCalledWith({ page: 2, per_page: 100 });
  });

  it("mempertahankan halaman 2 setelah mutasi dan tidak kembali ke halaman 1", async () => {
    listAccountsMock.mockReset().mockImplementation(({ page }: { page?: number }) =>
      Promise.resolve(
        page === 2
          ? { accounts: [SECOND_ACCOUNT], page: 2, per_page: 100, total: 150 }
          : { accounts: [ACCOUNT], page: 1, per_page: 100, total: 150 },
      ),
    );

    render(<InventoryPage />);
    await screen.findByText("Akun utama");
    fireEvent.click(screen.getByRole("button", { name: "Muat lebih banyak akun" }));
    await screen.findByText("Akun cadangan");

    fireEvent.click(screen.getByRole("button", { name: "Nonaktifkan akun Akun cadangan" }));
    fireEvent.click(screen.getByRole("button", { name: "Ya, nonaktifkan" }));

    await waitFor(() => expect(updateAccountMock).toHaveBeenCalledWith("acc-2", { status: "inactive" }));
    await waitFor(() => {
      const pageTwoCalls = listAccountsMock.mock.calls.filter(([params]) => params?.page === 2);
      expect(pageTwoCalls.length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText("Akun cadangan")).toBeInTheDocument();
  });

  it("menampilkan total server pada kartu akun inventaris dan label termuat", async () => {
    listAccountsMock.mockReset().mockResolvedValue({
      accounts: [ACCOUNT],
      page: 1,
      per_page: 100,
      total: 150,
    });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    expect(screen.getByText("150")).toBeInTheDocument();
    expect(screen.getByText("1 termuat · 1 produk (dari halaman termuat)")).toBeInTheDocument();
  });

  it("menampilkan akun baru di tabel setelah dibuat tanpa reload manual", async () => {
    let callCount = 0;
    listAccountsMock.mockImplementation(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ accounts: [ACCOUNT, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
      }
      const newAccount = {
        id: "acc-new",
        product_id: "prd-1",
        product: PRODUCT,
        label: "Akun baru",
        account_email: "akun-baru@necly.id",
        status: "active",
        sharing_limit: 8,
        expires_at: null,
        total_slots: 0,
        available_slots: 0,
        used_slots: 0,
        remaining_slots: 8,
        sellable: true,
      };
      return Promise.resolve({ accounts: [newAccount, ACCOUNT, SECOND_ACCOUNT], page: 1, per_page: 100, total: 3 });
    });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    // Pastikan akun awal ada di tabel
    expect(screen.getByText("Akun utama")).toBeInTheDocument();
    expect(screen.queryByText("Akun baru")).not.toBeInTheDocument();

    // Buka form tambah akun
    fireEvent.click(screen.getByRole("button", { name: "Tambah akun" }));
    fireEvent.change(screen.getByLabelText("Label akun"), { target: { value: "Akun baru" } });
    fireEvent.change(screen.getByLabelText("Email akun"), { target: { value: "akun-baru@necly.id" } });
    fireEvent.change(screen.getByLabelText("Kata sandi akun"), { target: { value: "kata-sandi" } });
    fireEvent.change(screen.getByLabelText("Limit sharing"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan akun" }));

    // Tunggu konfirmasi dan simpan
    await waitFor(() => expect(createAccountMock).toHaveBeenCalledTimes(1));
    await screen.findByText(/Akun "Akun baru" dibuat/);

    // Verifikasi: akun baru muncul di tabel tanpa reload manual
    await waitFor(() => expect(listAccountsMock).toHaveBeenCalledTimes(2));
    await screen.findByText("Akun baru");
    expect(screen.getByText("Akun baru")).toBeInTheDocument();
    expect(screen.getByText("Akun utama")).toBeInTheDocument(); // akun lama tetap ada
  });

  it("memperbarui tabel setelah mengedit akun tanpa reload manual", async () => {
    let callCount = 0;
    listAccountsMock.mockImplementation(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ accounts: [ACCOUNT, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
      }
      const updatedAccount = { ...ACCOUNT, label: "Akun utama diperbarui" };
      return Promise.resolve({ accounts: [updatedAccount, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
    });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    // Edit akun pertama
    fireEvent.click(screen.getByRole("button", { name: "Kelola akun Akun utama" }));
    fireEvent.change(screen.getByLabelText("Label akun"), { target: { value: "Akun utama diperbarui" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    // Konfirmasi perubahan
    // Klik pertama memunculkan modal konfirmasi
    expect(screen.getByText(/Konfirmasi perubahan akun Akun utama/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ya, terapkan perubahan" }));

    await waitFor(() =>
      expect(updateAccountMock).toHaveBeenCalledWith("acc-1", {
        label: "Akun utama diperbarui",
      }),
    );
    await screen.findByText(/Akun "Akun utama diperbarui" diperbarui/);

    // Verifikasi: tabel terupdate dengan label baru
    await waitFor(() => expect(listAccountsMock).toHaveBeenCalledTimes(2));
    await screen.findByText("Akun utama diperbarui");
    expect(screen.getByText("Akun utama diperbarui")).toBeInTheDocument();
  });

  it("memperbarui kapasitas akun di tabel setelah tambah slot tanpa reload manual", async () => {
    let callCount = 0;
    listAccountsMock.mockImplementation(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ accounts: [ACCOUNT, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
      }
      const updatedAccount = { ...ACCOUNT, total_slots: 5, available_slots: 3, remaining_slots: 0 };
      return Promise.resolve({ accounts: [updatedAccount, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
    });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    const row = screen.getByText("Akun utama").closest("tr");
    // Cek kapasitas awal
    expect(within(row as HTMLElement).getByText(/1 tersedia/)).toBeInTheDocument();

    // Tambah slot
    fireEvent.click(screen.getByRole("button", { name: "Tambah slot ke Akun utama" }));
    fireEvent.change(screen.getByLabelText("Jumlah slot"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan slot" }));

    // Konfirmasi tambah slot
    await waitFor(() => expect(createSlotsMock).not.toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Ya, tambahkan slot" }));

    await waitFor(() =>
      expect(createSlotsMock).toHaveBeenCalledWith({
        product_price_id: "price-1",
        quantity: 2,
        inventory_account_id: "acc-1",
      }),
    );
    await screen.findByText(/2 slot ditambahkan ke akun "Akun utama"/);

    // Verifikasi: tabel terupdate dengan kapasitas baru
    await waitFor(() => expect(listAccountsMock).toHaveBeenCalledTimes(2));
    const updatedRow = screen.getByText("Akun utama").closest("tr");
    expect(within(updatedRow as HTMLElement).getByText(/3 tersedia/)).toBeInTheDocument();
  });

  it("memperbarui status akun di tabel setelah nonaktifkan tanpa reload manual", async () => {
    // Mock listAccounts untuk mengembalikan status terupdate pada pemanggilan kedua
    let callCount = 0;
    listAccountsMock.mockImplementation(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ accounts: [ACCOUNT, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
      }
      // Pemanggilan kedua setelah updateAccount status - kembalikan akun dengan status inactive
      const updatedAccount = { ...ACCOUNT, status: "inactive" };
      return Promise.resolve({ accounts: [updatedAccount, SECOND_ACCOUNT], page: 1, per_page: 100, total: 2 });
    });

    render(<InventoryPage />);
    await screen.findByText("Akun utama");

    const row = screen.getByText("Akun utama").closest("tr");
    // Cek status awal Aktif (StatusBadge menampilkan "Aktif")
    expect(within(row as HTMLElement).getByText("Aktif")).toBeInTheDocument();

    // Nonaktifkan akun
    fireEvent.click(screen.getByRole("button", { name: "Nonaktifkan akun Akun utama" }));
    fireEvent.click(screen.getByRole("button", { name: "Ya, nonaktifkan" }));

    await waitFor(() => expect(updateAccountMock).toHaveBeenCalledWith("acc-1", { status: "inactive" }));
    await screen.findByText(/Akun "Akun utama" dinonaktifkan/);

    // Verifikasi: tabel terupdate dengan status Nonaktif (refreshAccounts dipanggil)
    await waitFor(() => expect(listAccountsMock).toHaveBeenCalledTimes(2));
    const updatedRow = screen.getByText("Akun utama").closest("tr");
    // StatusBadge untuk status "inactive" menampilkan "Nonaktif"
    expect(within(updatedRow as HTMLElement).getByText("Nonaktif")).toBeInTheDocument();
  });
});
