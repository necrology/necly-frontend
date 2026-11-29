"use client";

import { Minus, Plus, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { useState } from "react";

type QuantityStepperProps = {
  value: number;
  onChange: (next: number) => void;
  /** Jumlah terendah yang boleh dipilih. */
  min?: number;
  /** Jumlah tertinggi yang boleh dipilih, biasanya stok paket. */
  max?: number;
  /** Nama produk untuk melengkapi label pembaca layar. */
  itemName?: string;
  disabled?: boolean;
  className?: string;
};

/**
 * Pengubah jumlah dengan tombol minus/plus yang dipakai bersama.
 *
 * Ikon sebelumnya menempel di kiri tombol karena tombol berada di flex dan
 * ikonnya `display: block` tanpa perataan. Komponen ini memusatkan ikon,
 * menegakkan batas min/max, dan memberi label aksesibilitas yang konsisten.
 * Menampilkan tooltip informatif saat tombol + diklik di batas stok.
 */
export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = Number.POSITIVE_INFINITY,
  itemName,
  disabled = false,
  className,
}: QuantityStepperProps) {
  const suffix = itemName ? ` ${itemName}` : "";
  // Pastikan max adalah angka valid; jika tidak, gunakan Infinity sehingga tombol + tidak terkunci secara tidak disengaja.
  const effectiveMax = typeof max === "number" && Number.isFinite(max) && max > 0 ? max : Number.POSITIVE_INFINITY;
  const atMin = value <= min;
  const atMax = value >= effectiveMax;
  const [showTooltip, setShowTooltip] = useState(false);

  const handleIncrement = () => {
    if (atMax) {
      setShowTooltip(true);
      setTimeout(() => setShowTooltip(false), 2000);
      return;
    }
    onChange(Math.min(effectiveMax, value + 1));
  };

  return (
    <div className={cn("quantity", className)} role="group" aria-label={`Jumlah${suffix}`}>
      <button
        type="button"
        className="quantity-button"
        aria-label={`Kurangi jumlah${suffix}`}
        disabled={disabled || atMin}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus size={14} strokeWidth={2.5} aria-hidden="true" />
      </button>
      <span className="quantity-value" aria-live="polite" aria-atomic="true">{value}</span>
      <div style={{ position: "relative" }}>
        <button
          type="button"
          className="quantity-button"
          aria-label={atMax ? `Stok habis (maksimal ${effectiveMax})${suffix}` : `Tambah jumlah${suffix}`}
          disabled={disabled || atMax}
          onClick={handleIncrement}
          onMouseEnter={() => atMax && setShowTooltip(true)}
          onMouseLeave={() => setShowTooltip(false)}
          onFocus={() => atMax && setShowTooltip(true)}
          onBlur={() => setShowTooltip(false)}
        >
          <Plus size={14} strokeWidth={2.5} aria-hidden="true" />
        </button>
        {atMax && showTooltip && (
          <div
            className="quantity-tooltip"
            role="tooltip"
            style={{
              position: "absolute",
              bottom: "100%",
              left: "50%",
              transform: "translateX(-50%)",
              marginBottom: 8,
              padding: "6px 10px",
              background: "var(--danger)",
              color: "white",
              borderRadius: 6,
              fontSize: 11,
              whiteSpace: "nowrap",
              zIndex: 10,
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <Info size={10} />
              Stok tersisa {effectiveMax}. Tidak bisa melebihi batas ini.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
