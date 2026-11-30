import { afterEach, describe, expect, it, vi } from "vitest";
import {
  base64UrlEncode,
  createVapidAuthHeader,
  encryptPushPayload,
  loadVapidKeys,
} from "./web-push.server";
import {
  countryFlag,
  customerCountryKey,
  customerCountryLabel,
  customerFullName,
  FoxgenCustomerSearch,
} from "./foxgen-customers";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Web Push VAPID & RFC 8291 encryption", () => {
  it("derives a deterministic P-256 VAPID keypair from VAPID_KEY_SEED and signs ES256 JWTs", async () => {
    vi.stubEnv("VAPID_KEY_SEED", "test-seed-for-deterministic-vapid-keypair-123456");
    const first = await loadVapidKeys();
    const second = await loadVapidKeys();
    expect(first).not.toBeNull();
    expect(first?.publicKey).toBe(second?.publicKey);
    const header = await createVapidAuthHeader("https://fcm.googleapis.com/fcm/send/abc", first!);
    expect(header.startsWith("vapid t=")).toBe(true);
    expect(header).toContain(`, k=${first!.publicKey}`);
  });

  it("encrypts a push payload with aes128gcm for a P-256 subscriber", async () => {
    const uaKeys = (await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    )) as CryptoKeyPair;
    const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeys.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const encrypted = await encryptPushPayload(
      JSON.stringify({ title: "New order", body: "FG-001099" }),
      base64UrlEncode(uaPubRaw),
      base64UrlEncode(authSecret),
    );
    expect(encrypted.byteLength).toBeGreaterThan(86);
    expect(encrypted[20]).toBe(65); // 65-byte uncompressed ephemeral P-256 public key
  });
});

describe("Customer country, flags, and full name helpers", () => {
  it("formats country flag and name and supports country filter schema", () => {
    expect(countryFlag("IN")).toBe("🇮🇳");
    expect(countryFlag("BD")).toBe("🇧🇩");
    expect(customerCountryKey({ country: "in" })).toBe("IN");
    expect(customerCountryLabel({ country: "IN" })).toBe("🇮🇳 India");
    expect(customerCountryLabel({ country_code: "US", country_name: "United States" })).toBe(
      "🇺🇸 United States",
    );
    expect(
      customerFullName({
        name: "",
        external_id: "cust-1",
        data: { first_name: "Mirza", last_name: "Hossain" },
      }),
    ).toBe("Mirza Hossain");
    expect(FoxgenCustomerSearch.parse({ country: "IN" }).country).toBe("IN");
  });
});