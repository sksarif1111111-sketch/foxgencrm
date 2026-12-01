import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchStoreProof, probeStoreConnection } from "./foxgen-proof.server";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("private payment evidence", () => {
  it("reports a moved Store address instead of following the redirect", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 301, headers: { Location: "https://new.example.com/x" } }),
        ),
    );
    const r = await fetchStoreProof("order-id", "test-key");
    expect(r).toEqual({
      ok: false,
      error: "Store address changed — set STORE_BASE_URL to https://new.example.com",
    });
  });
  it("maps 401 to key mismatch and 502 to unreadable file", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    expect(JSON.stringify(await fetchStoreProof("o", "k"))).toContain("Key mismatch");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 502 })));
    expect(JSON.stringify(await fetchStoreProof("o", "k"))).toContain(
      "Store could not read the file",
    );
  });
  it("uses only the fixed Store endpoint with hidden server authorization", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(
        new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "image/png" } }),
      );
    vi.stubGlobal("fetch", f);
    expect((await fetchStoreProof("order-id", "test-key")).ok).toBe(true);
    expect(f.mock.calls[0]?.[0]).toBe(
      "https://foxyaihub.com/api/public/shop/v1/payment-proof/order-id",
    );
    expect(f.mock.calls[0]?.[1].redirect).toBe("manual");
  });
  it("loads wallet evidence only from the fixed top-up endpoint", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "image/png" } }),
      );
    vi.stubGlobal("fetch", fetcher);
    expect((await fetchStoreProof("topup-id", "test-key", "topup")).ok).toBe(true);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "https://foxyaihub.com/api/public/shop/v1/topup-proof/topup-id",
    );
  });
  it("rejects HTML and SVG instead of rendering untrusted proof content", async () => {
    for (const mime of ["text/html", "image/svg+xml"]) {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response("private", { headers: { "Content-Type": mime } })),
      );
      expect((await fetchStoreProof("id", "test")).ok).toBe(false);
    }
  });
  it("does not leak Store error bodies or treat missing proof support as success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("secret detail", { status: 404 })),
    );
    const result = await fetchStoreProof("id", "test");
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("secret detail");
  });
  it("probes the proof endpoint without an ID and accepts the expected 400 response", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 400 }));
    vi.stubGlobal("fetch", fetcher);
    expect(await probeStoreConnection("test-key")).toMatchObject({
      ok: true,
      reachable: true,
      status: 400,
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "https://foxyaihub.com/api/public/shop/v1/payment-proof/",
    );
    expect(fetcher.mock.calls[0]?.[1].redirect).toBe("manual");
  });
  it("distinguishes a rejected key from a moved address during the connection probe", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    expect(await probeStoreConnection("bad-key")).toMatchObject({
      ok: false,
      reachable: true,
      status: 401,
      error: expect.stringContaining("key was rejected"),
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 307 })));
    expect(await probeStoreConnection("test-key")).toMatchObject({
      ok: false,
      reachable: false,
      status: 307,
      error: expect.stringContaining("Store address changed"),
    });
  });
  it("fails the probe on an unexpected endpoint response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    expect(await probeStoreConnection("test-key")).toMatchObject({
      ok: false,
      reachable: true,
      status: 404,
    });
  });
  it("uses STORE_BASE_URL when set", async () => {
    vi.stubEnv("STORE_BASE_URL", "https://custom-store.example.com/");
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "image/png" } }),
      );
    vi.stubGlobal("fetch", fetcher);
    expect((await fetchStoreProof("order-1", "test-key")).ok).toBe(true);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "https://custom-store.example.com/api/public/shop/v1/payment-proof/order-1",
    );
  });
});
