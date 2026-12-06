import {
  filterDeliveryOutcomes,
  isDeliveryChannelSent,
  type CustomerAction,
  type DeliveryChannel,
  type FoxgenAction,
} from "./foxgen-orders";
import type { AnnouncementAction } from "./announcements";
import type { catalogueAction } from "./foxgen-catalogue";
import { getStoreBaseUrl } from "./store-url.server";
import { withDeliveryThanks } from "./delivery-thanks";

export type ActionResult =
  | {
      ok: true;
      channels?: Record<string, string>;
      delivery?: Record<string, string>;
      balance_usd?: number;
      eligible_count?: number;
      sent_count?: number;
      blocked_count?: number;
      failed_count?: number;
      opted_out_count?: number;
      status?: "sending" | "queued" | "sent";
      delivering?: boolean;
      broadcasts_enabled?: boolean;
      quiet_hours?: boolean;
    }
  | {
      ok: false;
      error: string;
      code?: string;
      channels?: Record<string, string>;
      delivery?: Record<string, string>;
    };

const CHANNEL_LABELS: Record<string, string> = {
  telegram: "Telegram",
  email: "Email",
  account: "Store account",
};

function safeText(value: unknown, max = 300): string | null {
  if (typeof value !== "string") return null;
  const clean = Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127 ? " " : character;
  })
    .join("")
    .trim();
  return clean ? clean.slice(0, max) : null;
}

function extractCount(body: object, key: string): number | undefined {
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10000000
    ? value
    : undefined;
}

function extractOutcomes(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries: Array<[string, string]> = [];
  for (const [key, raw] of Object.entries(value)) {
    if (!["telegram", "email", "account"].includes(key)) continue;
    const status =
      typeof raw === "string"
        ? raw
        : raw && typeof raw === "object" && "status" in raw && typeof raw.status === "string"
          ? raw.status
          : null;
    const clean = status?.trim();
    if (clean && /^[a-zA-Z0-9 _:-]{1,80}$/.test(clean)) entries.push([key, clean]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function formatFailedChannels(
  outcomes: Record<string, string> | undefined,
  failedList: unknown,
  allowedChannels?: ReadonlyArray<DeliveryChannel>,
): string | null {
  if (outcomes) {
    const entries = Object.entries(outcomes);
    const failed = entries.filter(([, state]) => !isDeliveryChannelSent(state));
    const list = failed.length ? failed : entries;
    if (list.length) {
      return list
        .map(
          ([channel, state]) =>
            `${CHANNEL_LABELS[channel] ?? channel}: ${state.replaceAll("_", " ")}`,
        )
        .join(" · ");
    }
  }
  if (Array.isArray(failedList)) {
    const allowed = allowedChannels?.length ? new Set<string>(allowedChannels) : null;
    const names = failedList
      .filter(
        (item): item is string =>
          typeof item === "string" && item in CHANNEL_LABELS && (!allowed || allowed.has(item)),
      )
      .map((item) => CHANNEL_LABELS[item]);
    if (names.length) return names.join(", ");
  }
  return null;
}

function mapStoreError(
  status: number,
  body: unknown,
  allowedChannels?: ReadonlyArray<DeliveryChannel>,
): Extract<ActionResult, { ok: false }> {
  if (status === 401 || status === 403) {
    return {
      ok: false,
      error: "The store did not authorize this action. Check the Store action key.",
    };
  }
  const record =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  const rawError = safeText(record?.["error"], 300);
  const errorAsCode = rawError && /^[A-Z][A-Z0-9_]{1,79}$/.test(rawError) ? rawError : undefined;
  const explicitCode = safeText(record?.["code"] ?? record?.["error_code"], 80) ?? undefined;
  const code = errorAsCode ?? explicitCode;
  const rawMessage = safeText(record?.["message"]) ?? (errorAsCode ? null : rawError);
  const channels = record
    ? filterDeliveryOutcomes(extractOutcomes(record["channels"]), allowedChannels)
    : undefined;
  const delivery = record
    ? filterDeliveryOutcomes(extractOutcomes(record["delivery"]), allowedChannels)
    : undefined;
  const outcomeMap = delivery ?? channels;

  if (code === "UNAUTHORIZED") {
    return {
      ok: false,
      code,
      error: "The store did not authorize this action. Check the Store action key.",
    };
  }
  if (code === "INSUFFICIENT_BALANCE") {
    return { ok: false, code, error: "Wallet balance is too low" };
  }
  if (code === "NOT_DELIVERED" || code === "DELIVERY_FAILED") {
    const details = formatFailedChannels(outcomeMap, record?.["failed_channels"], allowedChannels);
    return {
      ok: false,
      code,
      ...(channels ? { channels } : {}),
      ...(delivery ? { delivery } : {}),
      error: details
        ? `Delivery failed (${details})`
        : (rawMessage ?? "Delivery failed — nothing was sent to the customer."),
    };
  }
  if (code === "REQUEST_IN_PROGRESS") {
    return { ok: false, code, error: "Still processing, wait a moment" };
  }
  if (code === "ORDER_STATE_CONFLICT") {
    const emailBlocked = rawMessage && /\bawaiting_email\b/i.test(rawMessage);
    return {
      ok: false,
      code,
      error: emailBlocked
        ? "The Store is blocking this order while waiting for a buyer email. Telegram delivery should go to the order's chat; the Store's email requirement must be corrected."
        : rawMessage && /\b(already delivered|is delivered)\b/i.test(rawMessage)
          ? "The Store says this order is already delivered. Refresh to see its latest delivery status."
          : "The store order has changed. Refresh it before trying again.",
    };
  }
  if (status >= 400 && status < 500) {
    if (rawMessage) {
      return {
        ok: false,
        ...(code ? { code } : {}),
        ...(channels ? { channels } : {}),
        ...(delivery ? { delivery } : {}),
        error: rawMessage,
      };
    }
    return {
      ok: false,
      ...(code ? { code } : {}),
      error:
        status === 404
          ? "The store could not find the requested item or its actions endpoint."
          : status === 400 || status === 422
            ? "The store could not accept these details. Check the submitted information."
            : "The store could not complete this request. Refresh and try again.",
    };
  }
  if (status >= 200 && status < 300) {
    return {
      ok: false,
      ...(code ? { code } : {}),
      ...(channels ? { channels } : {}),
      ...(delivery ? { delivery } : {}),
      error:
        rawMessage ??
        "The store did not confirm this action. Refresh the store before trying again.",
    };
  }
  return {
    ok: false,
    error: "Could not reach the store. Check its latest status before trying again.",
  };
}

export async function callFoxgenAction(
  input:
    | FoxgenAction
    | CustomerAction
    | AnnouncementAction
    | (ReturnType<typeof catalogueAction> & { request_id: string }),
  options?: { allowedChannels?: ReadonlyArray<DeliveryChannel> },
): Promise<ActionResult> {
  const key = process.env["SHOP_CRM_ACTION_KEY"];
  if (!key)
    return {
      ok: false,
      error: "Store actions are not connected. Add the Store action key in Lovable secrets.",
    };
  let outgoing = input;
  if (input.action === "approve_and_deliver") {
    try {
      outgoing = { ...input, fields: withDeliveryThanks(input.fields) };
    } catch {
      return {
        ok: false,
        error: "Shorten delivery notes to leave room for the thank-you message.",
      };
    }
  }
  try {
    const { request_id: requestId, ...payload } = outgoing;
    const bodyText = JSON.stringify(
      input.action === "approve" ? { ...payload, send: false } : payload,
    );
    if (new TextEncoder().encode(bodyText).length > 16384)
      return { ok: false, error: "These details are too long. Shorten them before sending." };
    const response = await fetch(`${getStoreBaseUrl()}/api/public/shop/v1/actions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(requestId ? { "Idempotency-Key": requestId } : {}),
      },
      body: bodyText,
      signal: AbortSignal.timeout(25000),
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        error: "Store address changed — update STORE_BASE_URL; the redirect was not followed.",
      };
    }
    if (!response.ok) {
      // Never log provider bodies: delivery content and credentials can appear in them.
      console.error("Foxy AI Hub action failed", response.status);
      let errorBody: unknown = null;
      if (response.status >= 400 && response.status !== 401 && response.status !== 403) {
        try {
          errorBody = await response.json();
        } catch {
          errorBody = null;
        }
      }
      return mapStoreError(response.status, errorBody, options?.allowedChannels);
    }
    const body: unknown = await response.json();
    if (
      !body ||
      typeof body !== "object" ||
      !("ok" in body && body.ok === true) ||
      ("error" in body && body.error)
    ) {
      return mapStoreError(response.status, body, options?.allowedChannels);
    }
    // Only expose bounded delivery outcomes, never provider credentials or fulfilment content.
    const channels =
      "channels" in body
        ? filterDeliveryOutcomes(extractOutcomes(body.channels), options?.allowedChannels)
        : undefined;
    const delivery =
      "delivery" in body
        ? filterDeliveryOutcomes(extractOutcomes(body.delivery), options?.allowedChannels)
        : undefined;
    const audience =
      "audience" in body && body.audience && typeof body.audience === "object" && !Array.isArray(body.audience)
        ? body.audience
        : null;
    const eligibleCount =
      extractCount(body, "eligible_count") ??
      extractCount(body, "eligible") ??
      (audience ? extractCount(audience, "eligible") : undefined);
    const sentCount = extractCount(body, "sent_count");
    const blockedCount =
      extractCount(body, "blocked_count") ??
      (audience ? extractCount(audience, "blocked") : undefined);
    const failedCount = extractCount(body, "failed_count");
    const optedOutCount =
      extractCount(body, "opted_out_count") ??
      (audience ? extractCount(audience, "opted_out") : undefined);
    const broadcastStatus =
      "status" in body && typeof body.status === "string"
        ? body.status === "sent"
          ? ("sent" as const)
          : body.status === "queued"
            ? ("queued" as const)
            : body.status === "sending" ||
                body.status === "started" ||
                body.status === "processing" ||
                body.status === "in_progress"
              ? ("sending" as const)
              : undefined
        : undefined;
    const delivering =
      "delivering" in body && typeof body.delivering === "boolean" ? body.delivering : undefined;
    const broadcastsEnabled =
      "broadcasts_enabled" in body && typeof body.broadcasts_enabled === "boolean"
        ? body.broadcasts_enabled
        : undefined;
    const quietHours =
      "quiet_hours" in body && typeof body.quiet_hours === "boolean" ? body.quiet_hours : undefined;
    return {
      ok: true,
      ...(channels ? { channels } : {}),
      ...(delivery ? { delivery } : {}),
      ...("balance_usd" in body &&
      typeof body.balance_usd === "number" &&
      Number.isFinite(body.balance_usd)
        ? { balance_usd: body.balance_usd }
        : {}),
      ...(eligibleCount !== undefined ? { eligible_count: eligibleCount } : {}),
      ...(sentCount !== undefined ? { sent_count: sentCount } : {}),
      ...(blockedCount !== undefined ? { blocked_count: blockedCount } : {}),
      ...(failedCount !== undefined ? { failed_count: failedCount } : {}),
      ...(optedOutCount !== undefined ? { opted_out_count: optedOutCount } : {}),
      ...(broadcastStatus ? { status: broadcastStatus } : {}),
      ...(delivering !== undefined ? { delivering } : {}),
      ...(broadcastsEnabled !== undefined ? { broadcasts_enabled: broadcastsEnabled } : {}),
      ...(quietHours !== undefined ? { quiet_hours: quietHours } : {}),
    };
  } catch {
    return {
      ok: false,
      error:
        "Could not reach the store. The action may have reached it; check the store before trying again.",
    };
  }
}
