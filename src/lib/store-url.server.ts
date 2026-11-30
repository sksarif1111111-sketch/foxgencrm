const DEFAULT_STORE_URL = "https://foxgenofficial.lovable.app";
const DEFAULT_CRM_URL = "https://foxgencrm.lovable.app";
const DEFAULT_CRM_PREVIEW_URL =
  "https://project--89ef405a-3b92-4a46-a34f-3186c0336acf-dev.lovable.app";

function normalizeHttpsUrl(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return fallback;
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return fallback;
  }
}

export function getStoreBaseUrl(): string {
  return normalizeHttpsUrl(process.env["STORE_BASE_URL"], DEFAULT_STORE_URL);
}

export function getCrmBaseUrl(): string {
  return normalizeHttpsUrl(process.env["CRM_BASE_URL"], DEFAULT_CRM_URL);
}

export function getCrmPreviewBaseUrl(): string {
  return normalizeHttpsUrl(process.env["CRM_PREVIEW_URL"], DEFAULT_CRM_PREVIEW_URL);
}

export function getCrmSyncUrl(): string {
  return `${getCrmBaseUrl()}/api/public/store/sync`;
}

export function getCrmPreviewSyncUrl(): string {
  return `${getCrmPreviewBaseUrl()}/api/public/store/sync`;
}