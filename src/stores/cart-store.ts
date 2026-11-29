import { createStore } from "zustand/vanilla";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type CartProduct = {
  id: string;
  slug: string;
  name: string;
  category: string;
  /** Nama kategori asli dari API; label keranjang memakai ini bila ada. */
  categoryName?: string;
  price: number;
  stock: number;
  accessType?: string;
  product_price_id?: string;
  selectedDuration?: string;
  selectedPrice?: number;
  selectedStock?: number;
  /** Jumlah akun BERBEDA (distinct) yang masih bisa dibeli customer ini.
   *  Digunakan untuk membatasi quantity di stepper/checkout (NEC-257).
   *  Bila backend belum mengirim, fallback ke selectedStock/stock. */
  selectedMaxDistinctAccounts?: number;
  /** Jumlah perangkat yang dipilih pembeli di halaman detail produk (QA baris 38). */
  selectedDevice?: number;
};

export type CartItem = CartProduct & { quantity: number };

type CartState = {
  items: CartItem[];
  addItem: (item: CartProduct) => void;
  replaceItems: (items: CartItem[]) => void;
  setQuantity: (id: string, quantity: number) => void;
  removeItem: (id: string) => void;
  clear: () => void;
  itemCount: () => number;
};

function getItemKey(item: CartProduct): string {
  return item.product_price_id ?? item.id;
}

const initializer = (set: (partial: Partial<CartState> | ((state: CartState) => Partial<CartState>)) => void, get: () => CartState): CartState => ({
  items: [],
  addItem: (item) => set((state) => {
    // Cari item yang sudah ada berdasarkan key yang sama (product_price_id).
    // Jika key sama, tambahkan quantity dan clamp ke stok paket tersebut.
    const itemKey = getItemKey(item);
    const existingSameKey = state.items.find((entry) => getItemKey(entry) === itemKey);

    if (existingSameKey) {
      // Key sama (product_price_id sama): tambahkan quantity, clamp ke selectedStock/stock.
      // Hapus juga item lain dengan product id yang sama tapi key berbeda (legacy).
      const maxStock = item.selectedStock ?? item.stock ?? existingSameKey.selectedStock ?? existingSameKey.stock;
      const hasValidStock = typeof maxStock === "number" && maxStock > 0;
      const newQuantity = hasValidStock
        ? Math.min(existingSameKey.quantity + 1, maxStock)
        : existingSameKey.quantity + 1; // stok tidak diketahui: izinkan tambah (backend akan validasi)
      return {
        items: state.items
          .filter((entry) => entry.id !== item.id || getItemKey(entry) === itemKey)
          .map((entry) =>
            getItemKey(entry) === itemKey ? { ...entry, ...item, quantity: newQuantity } : entry,
          ),
      };
    }

    // Key berbeda tapi product id sama: ganti pilihan paket lama dengan yang baru.
    // Ini mempertahankan perilaku existing test: satu paket per produk di keranjang.
    const existingSameProduct = state.items.find((entry) => entry.id === item.id);
    if (existingSameProduct) {
      let selectionReplaced = false;
      return {
        items: state.items.flatMap((entry) => {
          if (entry.id !== item.id) return [entry];
          if (selectionReplaced) return [];
          selectionReplaced = true;
          return [{ ...item, quantity: 1 }];
        }),
      };
    }

    // Produk baru: tambahkan ke keranjang.
    return { items: [...state.items, { ...item, quantity: 1 }] };
  }),
  replaceItems: (items) => set({ items }),
  setQuantity: (id, quantity) => set((state) => {
    const entry = state.items.find((e) => getItemKey(e) === id);
    // Prioritas batas: selectedMaxDistinctAccounts (akun berbeda) > selectedStock > stock.
    // Batas akun berbeda adalah yang sebenarnya diperiksa backend (NEC-256/NEC-257).
    const maxDistinct = entry?.selectedMaxDistinctAccounts;
    const knownStock = entry?.selectedStock ?? entry?.stock;
    const effectiveMax = (typeof maxDistinct === "number" && maxDistinct > 0)
      ? maxDistinct
      : (typeof knownStock === "number" && knownStock > 0 ? knownStock : null);
    const hasValidMax = effectiveMax !== null;
    const currentQuantity = entry?.quantity ?? 1;
    let clampedQuantity: number;
    if (hasValidMax) {
      // Batas diketahui: clamp ke rentang 1..effectiveMax
      clampedQuantity = Math.max(1, Math.min(quantity, effectiveMax));
    } else {
      // Batas tidak diketahui: tidak boleh menaikkan quantity di atas nilai saat ini
      clampedQuantity = Math.max(1, Math.min(quantity, currentQuantity));
    }
    return {
      items: state.items.map((entry) =>
        getItemKey(entry) === id
          ? { ...entry, quantity: clampedQuantity }
          : entry,
      ),
    };
  }),
  removeItem: (id) => set((state) => ({ items: state.items.filter((entry) => getItemKey(entry) !== id) })),
  clear: () => set({ items: [] }),
  itemCount: () => get().items.reduce((sum, item) => sum + item.quantity, 0),
});

export const createCartStore = () => createStore<CartState>()(initializer);

export const useCartStore = create<CartState>()(
  persist(initializer, {
    name: "necly-cart",
    partialize: (state) => ({ items: state.items }),
  }),
);
