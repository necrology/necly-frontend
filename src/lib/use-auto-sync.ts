"use client";

import { useEffect, useRef } from "react";

export type UseAutoSyncOptions = {
  /** Nonaktifkan auto-sync, mis. saat mode demo atau data masih dimuat. */
  enabled?: boolean;
  /** Interval polling opsional dalam milidetik. Nonaktif bila kosong. */
  intervalMs?: number;
};

/**
 * Menyelaraskan data dashboard dengan server tanpa reload manual.
 *
 * Memicu `sync` saat tab kembali terlihat (`visibilitychange`) atau jendela
 * dashboard mendapat fokus. Dengan begitu mutasi yang terjadi di tab lain,
 * perangkat lain, atau panel lain (mis. status pesanan yang diubah dari modal
 * detail) langsung tercermin pada daftar dan kartu metrik yang sedang tampil.
 *
 * Callback terbaru selalu dipakai tanpa memasang ulang listener, dan sinkron
 * dilewati ketika tab sedang tersembunyi agar tidak menambah beban server.
 */
export function useAutoSync(
  sync: () => void | Promise<void>,
  options: UseAutoSyncOptions = {},
) {
  const { enabled = true, intervalMs } = options;
  const syncRef = useRef(sync);

  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let disposed = false;

    const run = () => {
      if (disposed) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void syncRef.current();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") run();
    };

    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", handleVisibility);

    const timer =
      typeof intervalMs === "number" && intervalMs > 0
        ? window.setInterval(run, intervalMs)
        : undefined;

    return () => {
      disposed = true;
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [enabled, intervalMs]);
}
