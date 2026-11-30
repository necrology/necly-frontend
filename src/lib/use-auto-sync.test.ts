import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAutoSync } from "./use-auto-sync";

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

afterEach(() => {
  setVisibility("visible");
  vi.useRealTimers();
});

describe("useAutoSync", () => {
  it("menyinkronkan data saat jendela kembali mendapat fokus", () => {
    const sync = vi.fn();
    renderHook(() => useAutoSync(sync));

    expect(sync).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("menyinkronkan data saat tab kembali terlihat", () => {
    const sync = vi.fn();
    renderHook(() => useAutoSync(sync));

    act(() => {
      setVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("tidak memanggil sinkron ketika tab masih tersembunyi", () => {
    const sync = vi.fn();
    renderHook(() => useAutoSync(sync));

    act(() => {
      setVisibility("hidden");
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it("melepas listener saat komponen di-unmount", () => {
    const sync = vi.fn();
    const { unmount } = renderHook(() => useAutoSync(sync));

    unmount();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it("tidak menyinkronkan apa pun ketika dinonaktifkan", () => {
    const sync = vi.fn();
    renderHook(() => useAutoSync(sync, { enabled: false }));

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it("memakai callback terbaru tanpa memasang ulang listener", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ sync }) => useAutoSync(sync), {
      initialProps: { sync: first },
    });

    rerender({ sync: second });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("melakukan polling berkala bila interval diisi", () => {
    vi.useFakeTimers();
    const sync = vi.fn();
    renderHook(() => useAutoSync(sync, { intervalMs: 5000 }));

    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(sync).toHaveBeenCalledTimes(3);
  });
});
