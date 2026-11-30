import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_A = P256_P - 3n;
const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n;
const P256_GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n;

const DEFAULT_SUBJECT = "mailto:mirzawebsolution@gmail.com";

function mod(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modInv(a: bigint, m: bigint): bigint {
  let [oldR, r] = [mod(a, m), m];
  let [oldS, s] = [1n, 0n];
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  return mod(oldS, m);
}

type Point = readonly [bigint, bigint] | null;

function pointAdd(p1: Point, p2: Point): Point {
  if (!p1) return p2;
  if (!p2) return p1;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (x1 === x2) {
    if (mod(y1 + y2, P256_P) === 0n) return null;
    const lam = mod((3n * x1 * x1 + P256_A) * modInv(2n * y1, P256_P), P256_P);
    const x3 = mod(lam * lam - 2n * x1, P256_P);
    const y3 = mod(lam * (x1 - x3) - y1, P256_P);
    return [x3, y3];
  }
  const lam = mod((y2 - y1) * modInv(x2 - x1, P256_P), P256_P);
  const x3 = mod(lam * lam - x1 - x2, P256_P);
  const y3 = mod(lam * (x1 - x3) - y1, P256_P);
  return [x3, y3];
}

function scalarMult(k: bigint): readonly [bigint, bigint] {
  let result: Point = null;
  let addend: Point = [P256_GX, P256_GY];
  let scalar = k;
  while (scalar > 0n) {
    if (scalar & 1n) result = pointAdd(result, addend);
    addend = pointAdd(addend, addend);
    scalar >>= 1n;
  }
  if (!result) throw new Error("Invalid P-256 scalar");
  return result;
}

function bigIntToBytes32(n: bigint): Uint8Array<ArrayBuffer> {
  const hex = n.toString(16).padStart(64, "0");
  const out = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return BigInt(`0x${hex || "0"}`);
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export interface VapidKeyMaterial {
  publicKey: string;
  privateKey: CryptoKey;
  subject: string;
}

export async function loadVapidKeys(): Promise<VapidKeyMaterial | null> {
  const subject = process.env["VAPID_SUBJECT"]?.trim() || DEFAULT_SUBJECT;
  const explicitPub = process.env["VAPID_PUBLIC_KEY"]?.trim();
  const explicitPriv = process.env["VAPID_PRIVATE_KEY"]?.trim();
  if (explicitPub && explicitPriv) {
    const pubBytes = base64UrlDecode(explicitPub);
    const privBytes = base64UrlDecode(explicitPriv);
    if (pubBytes.length !== 65 || pubBytes[0] !== 4 || privBytes.length !== 32) return null;
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        d: base64UrlEncode(privBytes),
        x: base64UrlEncode(pubBytes.slice(1, 33)),
        y: base64UrlEncode(pubBytes.slice(33, 65)),
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    return { publicKey: explicitPub, privateKey, subject };
  }
  const seed = process.env["VAPID_KEY_SEED"]?.trim();
  if (!seed) return null;
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`foxgen-vapid:${seed}`)),
  );
  const d = (bytesToBigInt(digest) % (P256_N - 1n)) + 1n;
  const [x, y] = scalarMult(d);
  const dBytes = bigIntToBytes32(d);
  const xBytes = bigIntToBytes32(x);
  const yBytes = bigIntToBytes32(y);
  const pubBytes = concatBytes(new Uint8Array([4]), xBytes, yBytes);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: base64UrlEncode(dBytes),
      x: base64UrlEncode(xBytes),
      y: base64UrlEncode(yBytes),
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  return { publicKey: base64UrlEncode(pubBytes), privateKey, subject };
}

export async function createVapidAuthHeader(
  endpoint: string,
  vapid: VapidKeyMaterial,
): Promise<string> {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const header = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ aud, exp, sub: vapid.subject })),
  );
  const signingInput = new TextEncoder().encode(`${header}.${payload}`);
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, vapid.privateKey, signingInput),
  );
  return `vapid t=${header}.${payload}.${base64UrlEncode(sig)}, k=${vapid.publicKey}`;
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, { name: "HKDF" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** Encrypts a UTF-8 push payload using RFC 8291 (aes128gcm) with Web Crypto. */
export async function encryptPushPayload(
  plaintext: string,
  p256dhB64: string,
  authB64: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublicBytes = base64UrlDecode(p256dhB64);
  const authSecret = base64UrlDecode(authB64);
  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaPublicKey }, ephemeral.privateKey, 256),
  );
  const keyInfo = concatBytes(
    new TextEncoder().encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
  );
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, concatBytes(new TextEncoder().encode("Content-Encoding: aes128gcm\0")), 16);
  const nonce = await hkdf(salt, ikm, concatBytes(new TextEncoder().encode("Content-Encoding: nonce\0")), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const padded = concatBytes(new TextEncoder().encode(plaintext), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded),
  );
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  return concatBytes(salt, rs, new Uint8Array([asPublicBytes.length]), asPublicBytes, ciphertext);
}

export interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export async function sendWebPush(
  sub: Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">,
  message: PushMessage,
  vapid: VapidKeyMaterial,
): Promise<{ ok: boolean; status: number; gone: boolean }> {
  const encrypted = await encryptPushPayload(JSON.stringify(message), sub.p256dh, sub.auth);
  const authHeader = await createVapidAuthHeader(sub.endpoint, vapid);
  const response = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      TTL: "86400",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Urgency: "high",
    },
    body: encrypted,
    signal: AbortSignal.timeout(8000),
    redirect: "manual",
  });
  return {
    ok: response.status >= 200 && response.status < 300,
    status: response.status,
    gone: response.status === 404 || response.status === 410,
  };
}

export async function broadcastWebPush(
  db: SupabaseClient<Database>,
  message: PushMessage,
): Promise<{ sent: number; failed: number; removed: number }> {
  const vapid = await loadVapidKeys();
  if (!vapid) return { sent: 0, failed: 0, removed: 0 };
  const { data: subs, error } = await db
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth");
  if (error || !subs?.length) return { sent: 0, failed: 0, removed: 0 };
  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];
  await Promise.all(
    subs.map(async (sub) => {
      try {
        const result = await sendWebPush(sub, message, vapid);
        if (result.ok) sent++;
        else {
          failed++;
          if (result.gone) expiredIds.push(sub.id);
        }
      } catch {
        failed++;
      }
    }),
  );
  if (expiredIds.length) {
    await db.from("push_subscriptions").delete().in("id", expiredIds);
  }
  return { sent, failed, removed: expiredIds.length };
}