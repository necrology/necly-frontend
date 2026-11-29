import { describe, expect, it } from "vitest";
import { useCartStore } from "@/stores/cart-store";
import { reconcileCartItems } from "@/lib/cart-reconciliation";
import type { ApiProduct } from "@/lib/api";

// UUID format for product_price_id to match reconciliation logic
const PRICE_ID = "0192f0a4-0000-0000-0000-000000000006";
const PRODUCT_ID = "0192f0a3-0000-0000-0000-000000000003";

const mockCatalog: ApiProduct[] = [{
  id: PRODUCT_ID,
  name: "Test Product",
  slug: "test-prod",
  description: "Desc",
  category: { id: "cat-1", name: "Streaming", slug: "streaming" },
  prices: [{
    id: PRICE_ID,
    amount: 50_000,
    active: true,
    available_slots: 2, // stok live 2
    duration: { name: "1 Bulan", days: 30 },
  }],
}];

describe("NEC-255: Batas quantity mengikuti stok terbaru", () => {
  it("addItem dengan stok 2 tidak melebihi stok saat ditambahkan berulang kali", () => {
    useCartStore.setState({ items: [] });
    const productItem = {
      id: PRODUCT_ID,
      slug: "test-prod",
      name: "Test Product",
      category: "Streaming",
      price: 50_000,
      stock: 2,
      product_price_id: PRICE_ID,
      selectedStock: 2,
    };

    // Tambah pertama (qty 1)
    useCartStore.getState().addItem(productItem);
    expect(useCartStore.getState().items[0].quantity).toBe(1);

    // Tambah kedua (qty harusnya naik jadi 2)
    useCartStore.getState().addItem(productItem);
    expect(useCartStore.getState().items[0].quantity).toBe(2);

    // Tambah ketiga (stok 2, quantity tidak boleh melebihi 2)
    useCartStore.getState().addItem(productItem);
    expect(useCartStore.getState().items[0].quantity).toBe(2);
  });

  it("setQuantity menghormati batas stok (stok 2 tidak bisa 3, bisa 1 dan 2)", () => {
    useCartStore.setState({
      items: [{
        id: PRODUCT_ID,
        slug: "test-prod",
        name: "Test Product",
        category: "Streaming",
        price: 50_000,
        stock: 2,
        selectedStock: 2,
        product_price_id: PRICE_ID,
        quantity: 1,
      }],
    });

    // Set qty ke 2 (valid)
    useCartStore.getState().setQuantity(PRICE_ID, 2);
    expect(useCartStore.getState().items[0].quantity).toBe(2);

    // Set qty ke 3 (melebihi stok 2, harus ter-clamp ke 2)
    useCartStore.getState().setQuantity(PRICE_ID, 3);
    expect(useCartStore.getState().items[0].quantity).toBe(2);

    // Set qty ke 1 (valid)
    useCartStore.getState().setQuantity(PRICE_ID, 1);
    expect(useCartStore.getState().items[0].quantity).toBe(1);
  });

  it("stok 0 / kosong tidak bisa menambah sama sekali (max = 0 atau tidak valid)", () => {
    useCartStore.setState({
      items: [{
        id: PRODUCT_ID,
        slug: "test-prod",
        name: "Test Product",
        category: "Streaming",
        price: 50_000,
        stock: 0,
        selectedStock: 0,
        product_price_id: PRICE_ID,
        quantity: 1,
      }],
    });

    // Coba set qty ke 2 dengan stok 0
    useCartStore.getState().setQuantity(PRICE_ID, 2);
    // Karena stok 0 (tidak valid / <= 0), quantity tidak boleh naik dari currentQuantity (1)
    expect(useCartStore.getState().items[0].quantity).toBe(1);
  });

  it("rekonsiliasi memperbarui stok basi dari katalog (tersimpan 5, katalog sekarang 2) dan max menjadi 2", () => {
    const staleItem = {
      id: PRODUCT_ID,
      slug: "test-prod",
      name: "Test Product",
      category: "Streaming",
      price: 50_000,
      stock: 5, // snapshot lama basi
      selectedStock: 5, // snapshot lama basi
      product_price_id: PRICE_ID,
      selectedDuration: "1 Bulan",
      quantity: 3, // qty melebihi stok live 2
    };

    const result = reconcileCartItems([staleItem], mockCatalog);

    // Karena quantity (3) > available_slots (2), rekonsiliasi menandai stock_exceeded / unresolved
    expect(result.unresolved).toBeGreaterThan(0);
    expect(result.issues).toContainEqual(expect.objectContaining({ reason: "stock_exceeded" }));
  });

  it("rekonsiliasi memperbarui stok basi ketika quantity <= stok live baru", () => {
    const staleItem = {
      id: PRODUCT_ID,
      slug: "test-prod",
      name: "Test Product",
      category: "Streaming",
      price: 50_000,
      stock: 5, // snapshot lama basi
      selectedStock: 5, // snapshot lama basi
      product_price_id: PRICE_ID,
      selectedDuration: "1 Bulan",
      quantity: 2, // qty 2, valid terhadap stok live 2
    };

    const result = reconcileCartItems([staleItem], mockCatalog);

    expect(result.unresolved).toBe(0);
    expect(result.items[0].stock).toBe(2);
    expect(result.items[0].selectedStock).toBe(2);
    expect(result.items[0].quantity).toBe(2);
  });
});
