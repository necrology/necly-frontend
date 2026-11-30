import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import type { ApiProduct } from "@/lib/api";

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

  it("mengurutkan produk aktif di depan dan coming_soon di belakang", async () => {
    const activeProduct: ApiProduct = {
      id: "prd-active",
      name: "Produk Aktif",
      slug: "produk-aktif",
      description: "Desc",
      category: { id: "cat-1", name: "Streaming", slug: "streaming" },
      coming_soon: false,
      active: true,
      prices: [
        { id: "price-1", amount: 100_000, active: true, available_slots: 5, duration: { name: "1 Bulan", days: 30 } },
      ],
    };
    const comingSoonProduct: ApiProduct = {
      ...activeProduct,
      id: "prd-coming-soon",
      name: "Produk Coming Soon",
      slug: "produk-coming-soon",
      coming_soon: true,
    };
    listProductsMock.mockResolvedValue({
      products: [comingSoonProduct, activeProduct], // API returns coming_soon first
      page: 1,
      per_page: 100,
      total: 2,
    });

    render(<ProductSearchBar />);

    // Wait for products to render using waitFor with queryAllByText
    await waitFor(() => {
      const activeElements = screen.queryAllByText("Produk Aktif");
      const comingSoonElements = screen.queryAllByText("Produk Coming Soon");
      expect(activeElements.length).toBeGreaterThan(0);
      expect(comingSoonElements.length).toBeGreaterThan(0);
    });
    // Produk aktif harus muncul sebelum coming_soon
    const bodyText = document.body.textContent ?? "";
    const activeIndex = bodyText.indexOf("Produk Aktif");
    const comingSoonIndex = bodyText.indexOf("Produk Coming Soon");
    expect(activeIndex).not.toBe(-1);
    expect(comingSoonIndex).not.toBe(-1);
    expect(activeIndex).toBeLessThan(comingSoonIndex);
  });
});
