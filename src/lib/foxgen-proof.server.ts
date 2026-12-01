import { getStoreBaseUrl } from "./store-url.server";

export async function probeStoreConnection(key: string) {
  const response = await fetch(`${getStoreBaseUrl()}/api/public/shop/v1/payment-proof/`, {
    headers: { Authorization: `Bearer ${key}` },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (response.status >= 300 && response.status < 400) {
    return {
      ok: false as const,
      reachable: false as const,
      status: response.status,
      error: "Store address changed — update STORE_BASE_URL; the redirect was not followed.",
    };
  }
  if (response.status === 400) {
    return {
      ok: true as const,
      reachable: true as const,
      status: response.status,
      message: "Store reached and the action key was accepted.",
    };
  }
  if (response.status === 401) {
    return {
      ok: false as const,
      reachable: true as const,
      status: response.status,
      error: "Store reached, but the action key was rejected.",
    };
  }
  return {
    ok: false as const,
    reachable: true as const,
    status: response.status,
    error: `Store returned an unexpected response (${response.status}); expected 400 or 401.`,
  };
}

export async function fetchStoreProof(
  orderId: string,
  key: string,
  kind: "order" | "topup" = "order",
) {
  const resource = kind === "topup" ? "topup-proof" : "payment-proof";
  const response = await fetch(
    `${getStoreBaseUrl()}/api/public/shop/v1/${resource}/${encodeURIComponent(orderId)}`,
    {
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "image/jpeg,image/png,image/webp,application/pdf",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    },
  );
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    let origin = "";
    try {
      origin = location ? new URL(location, getStoreBaseUrl()).origin : "";
    } catch {
      origin = "";
    }
    return {
      ok: false as const,
      error: origin
        ? `Store address changed — set STORE_BASE_URL to ${origin}`
        : "Store address changed — update STORE_BASE_URL",
    };
  }
  if (!response.ok)
    return {
      ok: false as const,
      error:
        response.status === 401 || response.status === 403
          ? "Key mismatch — the Store did not accept the CRM action key."
          : response.status === 404
            ? "No screenshot in Store for this record."
            : response.status === 502
              ? "Store could not read the file."
              : "The Store could not load this private screenshot. Try again or review it in Store admin.",
    };
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim();
  if (!mime || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime))
    return { ok: false as const, error: "The Store did not return a supported payment slip." };
  const reader = response.body?.getReader();
  if (!reader) return { ok: false as const, error: "The payment slip was empty." };
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.byteLength;
    if (size > 5 * 1024 * 1024) {
      await reader.cancel();
      return {
        ok: false as const,
        error: "The payment slip exceeds the 5 MB preview limit. Review it in Store admin.",
      };
    }
    chunks.push(result.value);
  }
  if (!size) return { ok: false as const, error: "The payment slip was empty." };
  return { ok: true as const, mime, base64: Buffer.concat(chunks).toString("base64") };
}
