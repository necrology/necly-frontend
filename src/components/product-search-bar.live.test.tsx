import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chooseSearchableOption, searchableSelectedText } from "@/test/searchable-select";

const { listProductsMock } = vi.hoisted(() => ({ listProductsMock: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    DEMO_MODE: false,
    catalogApi: { ...actual.catalogApi, listProducts: listProductsMock },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ProductSearchBar } from "./product-search-bar";
import { useAuthStore, type ApiProduct } from "@/lib/api";

function liveProduct() {
  return {
    id: "0192f0a3-0000-0000-0000-000000000001",
    name: "Netflix Premium",
    slug: "netflix-premium",
    description: "Slot Netflix",
    category: { id: "0192f0a2-0000-0000-0000-000000000001", name: "Streaming Video", slug: "video-streaming" },
    prices: [
      { id: "0192f0a4-0000-0000-0000-000000000001", amount: 186_000, active: true, available_slots: 1, duration: { name: "1 Bulan", days: 30 } },
    ],
  };
}

describe("katalog live", () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
    listProductsMock.mockReset();
    listProductsMock.mockResolvedValue({
      products: [
        liveProduct(),
        {
          ...liveProduct(),
          id: "0192f0a3-0000-0000-0000-000000000004",
          name: "Apple Music Family",
          slug: "apple-music-family",
          category: { id: "0192f0a2-0000-0000-0000-000000000003", name: "Produktivitas Bersama", slug: "productivity-suites" },
        },
      ],
      page: 1,
      per_page: 100,
      total: 2,
    });
  });

  it("menampilkan produk dari API dan menautkan id harga live", async () => {
    render(<ProductSearchBar />);

    expect(await screen.findByText("Netflix Premium")).toBeInTheDocument();
    expect(listProductsMock).toHaveBeenCalledWith({ per_page: 100 });
    // Tombol Pesan sekarang adalah button yang push ke /checkout, bukan link
    expect(screen.getAllByRole("button", { name: "Pesan" })[0]).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Pilih kategori" })).toBeInTheDocument();
    expect(searchableSelectedText("Pilih kategori")).toBe("Semua Kategori");
  });

  it("memfilter hasil memakai kategori turunan katalog", async () => {
    render(<ProductSearchBar />);
    await screen.findByText("Netflix Premium");

    chooseSearchableOption("Pilih kategori", "Produktivitas Bersama");

    expect(screen.getByText("Apple Music")).toBeInTheDocument();
    expect(screen.queryByText("Netflix Premium")).not.toBeInTheDocument();
  });

  it("tidak memakai data contoh ketika API gagal", async () => {
    listProductsMock.mockRejectedValue(new Error("Network error"));
    render(<ProductSearchBar />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/Produk belum dapat dimuat/);
    // Produk dari data contoh tidak boleh muncul sebagai fallback diam-diam.
    expect(screen.queryByText("Apple One")).not.toBeInTheDocument();
  });

  it("mengurutkan produk aktif di depan dan coming_soon di belakang pada mode catalog dengan sort stabil (sebelum & setelah login)", async () => {
    const baseProduct: ApiProduct = {
      id: "prd-base",
      name: "Base",
      slug: "base",
      description: "Desc",
      category: { id: "cat-1", name: "Produktivitas", slug: "productivity" },
      coming_soon: false,
      active: true,
      prices: [
        { id: "price-1", amount: 100_000, active: true, available_slots: 5, duration: { name: "1 Bulan", days: 30 } },
      ],
    };
    const mixedProducts: ApiProduct[] = [
      { ...baseProduct, id: "prd-cs-1", name: "Disney Plus Hotstar", slug: "disney-plus-hotstar", coming_soon: true },
      { ...baseProduct, id: "prd-act-1", name: "ChatGPT Plus", slug: "chatgpt-plus", coming_soon: false },
      { ...baseProduct, id: "prd-cs-2", name: "Viu Premium", slug: "viu-premium", coming_soon: true },
      { ...baseProduct, id: "prd-act-2", name: "Canva Pro", slug: "canva-pro", coming_soon: false },
    ];
    listProductsMock.mockResolvedValue({
      products: mixedProducts,
      page: 1,
      per_page: 100,
      total: mixedProducts.length,
    });

    // 1. Belum login
    const { unmount } = render(<ProductSearchBar mode="catalog" />);
    await screen.findByRole("heading", { level: 3, name: "ChatGPT Plus" });
    const guestHeadings = screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent);
    expect(guestHeadings).toEqual([
      "ChatGPT Plus",
      "Canva Pro",
      "Disney Plus Hotstar",
      "Viu Premium",
    ]);
    unmount();

    // 2. Setelah login
    useAuthStore.getState().setAuth(
      {
        id: "usr-1",
        email: "qa@necly.id",
        name: "QA User",
        role: "customer",
        emailVerifiedAt: "2026-01-01T00:00:00Z",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      "token-qa",
      3600,
    );

    render(<ProductSearchBar mode="catalog" />);
    await screen.findByRole("heading", { level: 3, name: "ChatGPT Plus" });
    const authedHeadings = screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent);
    expect(authedHeadings).toEqual([
      "ChatGPT Plus",
      "Canva Pro",
      "Disney Plus Hotstar",
      "Viu Premium",
    ]);
  });

  it("tetap menempatkan produk aktif di awal pada mode preview meskipun coming_soon cocok previewProductSlugs (sebelum & setelah login)", async () => {
    const baseProduct: ApiProduct = {
      id: "prd-base",
      name: "Base",
      slug: "base",
      description: "Desc",
      category: { id: "cat-1", name: "Streaming", slug: "streaming" },
      coming_soon: false,
      active: true,
      prices: [
        { id: "price-1", amount: 100_000, active: true, available_slots: 5, duration: { name: "1 Bulan", days: 30 } },
      ],
    };
    const previewMixed: ApiProduct[] = [
      { ...baseProduct, id: "prd-cs-disney", name: "Disney Plus Hotstar", slug: "disney-plus-hotstar", coming_soon: true },
      { ...baseProduct, id: "prd-cs-viu", name: "Viu Premium", slug: "viu-premium", coming_soon: true },
      { ...baseProduct, id: "prd-cs-netflix", name: "Netflix Premium", slug: "netflix-premium", coming_soon: true },
      { ...baseProduct, id: "prd-act-gpt", name: "ChatGPT Plus", slug: "chatgpt-plus", coming_soon: false },
    ];
    listProductsMock.mockResolvedValue({
      products: previewMixed,
      page: 1,
      per_page: 100,
      total: previewMixed.length,
    });

    // Sebelum login
    const { unmount } = render(<ProductSearchBar mode="preview" limit={4} />);
    await screen.findByRole("heading", { level: 3, name: "ChatGPT Plus" });
    const guestHeadings = screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent);
    expect(guestHeadings).toEqual([
      "ChatGPT Plus",
      "Disney Plus Hotstar",
      "Viu Premium",
      "Netflix Premium",
    ]);
    unmount();

    // Setelah login
    useAuthStore.getState().setAuth(
      {
        id: "usr-1",
        email: "qa@necly.id",
        name: "QA User",
        role: "customer",
        emailVerifiedAt: "2026-01-01T00:00:00Z",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      "token-qa",
      3600,
    );

    render(<ProductSearchBar mode="preview" limit={4} />);
    await screen.findByRole("heading", { level: 3, name: "ChatGPT Plus" });
    const authedHeadings = screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent);
    expect(authedHeadings).toEqual([
      "ChatGPT Plus",
      "Disney Plus Hotstar",
      "Viu Premium",
      "Netflix Premium",
    ]);
  });
});
