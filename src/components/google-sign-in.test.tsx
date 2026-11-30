import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { providersMock } = vi.hoisted(() => ({ providersMock: vi.fn() }));

vi.mock("@/lib/api", () => ({
  authApi: {
    authProviders: providersMock,
    googleLoginUrl: "https://api.example.test/api/v1/auth/google",
  },
}));

import { GoogleSignInButton } from "./google-sign-in";

describe("tombol masuk dengan Google", () => {
  beforeEach(() => {
    providersMock.mockReset();
  });

  // A button that leads to a Google error page is worse than no button, so an
  // unconfigured deployment must render nothing at all.
  it("tidak menampilkan apa pun ketika backend melaporkan Google nonaktif", async () => {
    providersMock.mockResolvedValue({ password: true, google: false });

    const { container } = render(<GoogleSignInButton label="Masuk dengan Google" />);

    await waitFor(() => expect(providersMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("menampilkan tautan ke endpoint Google dan bantuan akun ketika aktif", async () => {
    providersMock.mockResolvedValue({ password: true, google: true });

    render(
      <GoogleSignInButton
        label="Masuk dengan Google"
        help="Masuk dengan Google memakai akun yang sedang aktif di browser ini."
      />,
    );

    const link = await screen.findByRole("link", { name: /Masuk dengan Google/ });
    expect(link).toHaveAttribute("href", "https://api.example.test/api/v1/auth/google");
    expect(screen.getByText("atau")).toBeInTheDocument();
    expect(screen.getByText(/akun yang sedang aktif di browser ini/)).toBeInTheDocument();
  });

  // Pemeriksaan berjalan lewat jaringan. Kalau gagal, tombol harus TETAP
  // tampil: pengguna lebih baik melihat tombol yang bisa dicoba daripada
  // kehilangan satu-satunya jalan masuk lewat Google karena gangguan sesaat.
  it("tetap menampilkan tombol ketika pemeriksaan provider gagal", async () => {
    providersMock.mockRejectedValue(new Error("offline"));

    render(<GoogleSignInButton label="Masuk dengan Google" />);

    await waitFor(() => expect(providersMock).toHaveBeenCalled());
    expect(await screen.findByRole("link", { name: /Masuk dengan Google/ })).toHaveAttribute(
      "href",
      "https://api.example.test/api/v1/auth/google",
    );
  });

  it("menampilkan tombol sejak render pertama, sebelum pemeriksaan selesai", () => {
    providersMock.mockReturnValue(new Promise(() => undefined));

    render(<GoogleSignInButton label="Masuk dengan Google" />);

    expect(screen.getByRole("link", { name: /Masuk dengan Google/ })).toBeInTheDocument();
    expect(screen.getByText("atau")).toBeInTheDocument();
  });
});
