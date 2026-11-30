import { z } from "zod";
import { deliveryEmails, orderData, timestamp, type FoxgenOrder } from "./foxgen-orders";

export const FoxgenCustomerSearch = z.object({
  q: z.preprocess(
    (value) => (typeof value === "number" && Number.isFinite(value) ? String(value) : value),
    z.string().max(100).optional().catch(undefined),
  ),
  orders: z.enum(["all", "with", "without"]).optional().catch(undefined),
  country: z.string().trim().max(60).optional().catch(undefined),
  page: z.number().int().min(0).optional().catch(undefined),
});
export type FoxgenCustomerFilters = z.infer<typeof FoxgenCustomerSearch>;

export function countryFlag(code: string | null | undefined): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return "";
  const upper = code.toUpperCase();
  return String.fromCodePoint(
    0x1f1e6 + upper.charCodeAt(0) - 65,
    0x1f1e6 + upper.charCodeAt(1) - 65,
  );
}

export function customerCountryCode(data: FoxgenOrder["data"]): string | null {
  const d = orderData(data);
  const rawCode = typeof d["country_code"] === "string" ? d["country_code"].trim() : "";
  if (/^[A-Za-z]{2}$/.test(rawCode)) return rawCode.toUpperCase();
  const rawCountry = typeof d["country"] === "string" ? d["country"].trim() : "";
  if (/^[A-Za-z]{2}$/.test(rawCountry)) return rawCountry.toUpperCase();
  return null;
}

export function customerCountryKey(data: FoxgenOrder["data"]): string | null {
  const code = customerCountryCode(data);
  if (code) return code;
  const d = orderData(data);
  const raw =
    typeof d["country_name"] === "string"
      ? d["country_name"].trim()
      : typeof d["country"] === "string"
        ? d["country"].trim()
        : "";
  return raw || null;
}

export function customerCountryLabel(data: FoxgenOrder["data"]): string | null {
  const d = orderData(data);
  const code = customerCountryCode(data);
  const explicitName =
    typeof d["country_name"] === "string" && d["country_name"].trim()
      ? d["country_name"].trim()
      : typeof d["country"] === "string" &&
          d["country"].trim() &&
          !/^[A-Za-z]{2}$/.test(d["country"].trim())
        ? d["country"].trim()
        : null;
  let regionName = explicitName;
  if (!regionName && code) {
    try {
      const display = new Intl.DisplayNames(["en"], { type: "region" }).of(code);
      if (display && display !== code) regionName = display;
    } catch {
      regionName = null;
    }
  }
  const flag = countryFlag(code);
  const textLabel = regionName ?? code;
  if (!textLabel) return null;
  return flag ? `${flag} ${textLabel}` : textLabel;
}

export function customerFullName(
  customer: Pick<FoxgenOrder, "name" | "external_id" | "data">,
): string {
  const d = orderData(customer.data);
  const first = typeof d["first_name"] === "string" ? d["first_name"].trim() : "";
  const last = typeof d["last_name"] === "string" ? d["last_name"].trim() : "";
  const combined = [first, last].filter(Boolean).join(" ");
  if (combined) return combined;
  if (customer.name.trim()) return customer.name.trim();
  const fallback = d["name"] ?? d["customer_name"];
  if (typeof fallback === "string" && fallback.trim()) return fallback.trim();
  return customer.external_id;
}

export function snapshotNumber(data: FoxgenOrder["data"], key: string): number | null {
  const value = orderData(data)[key];
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function telegramChatUrl(usernameValue: unknown, telegramIdValue?: unknown): string | null {
  if (typeof usernameValue === "string") {
    const username = usernameValue.trim().replace(/^@/, "");
    if (/^[a-zA-Z0-9_]{5,32}$/.test(username)) return `https://t.me/${username}`;
  }
  const idText =
    typeof telegramIdValue === "number" && Number.isSafeInteger(telegramIdValue)
      ? String(telegramIdValue)
      : typeof telegramIdValue === "string"
        ? telegramIdValue.trim()
        : "";
  if (/^[1-9]\d{4,19}$/.test(idText)) return `tg://user?id=${idText}`;
  return null;
}

export function memberNumber(customer: Pick<FoxgenOrder, "external_id" | "data">): string {
  const value = orderData(customer.data)["member_number"];
  return typeof value === "string" && value.trim() ? value : customer.external_id;
}

export function walletBalance(data: FoxgenOrder["data"]): number | null {
  const value = orderData(data)["wallet_balance"];
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

export function memberPayments(records: FoxgenOrder[], id: string): FoxgenOrder[] {
  return records
    .filter(
      (record) =>
        record.integration_id === "foxgen" &&
        record.entity === "payments" &&
        customerExternalId(record.data) === id,
    )
    .sort(
      (a, b) =>
        b.source_updated_at.localeCompare(a.source_updated_at) ||
        a.external_id.localeCompare(b.external_id),
    );
}

export function customerExternalId(data: FoxgenOrder["data"]): string | null {
  const value = orderData(data)["customer_external_id"];
  return typeof value === "string" && value.trim() ? value : null;
}

export function recentCustomerDeliveryEmails(
  customer: Pick<FoxgenOrder, "external_id" | "data">,
  orders: FoxgenOrder[],
): string[] {
  const latest = orders
    .filter(
      (order) =>
        order.integration_id === "foxgen" &&
        order.entity === "orders" &&
        customerExternalId(order.data) === customer.external_id &&
        deliveryEmails(orderData(order.data)).length > 0,
    )
    .sort((a, b) => {
      const time = (order: FoxgenOrder) => {
        const d = orderData(order.data);
        return (
          timestamp(d["created_at"] ?? d["order_created_at"]) ??
          timestamp(order.source_updated_at) ??
          0
        );
      };
      return time(b) - time(a) || a.external_id.localeCompare(b.external_id);
    })[0];
  return latest ? deliveryEmails(orderData(latest.data)) : deliveryEmails(orderData(customer.data));
}

export function customerOrderCounts(
  orders: Pick<FoxgenOrder, "integration_id" | "entity" | "data">[],
) {
  const counts = new Map<string, number>();
  for (const order of orders) {
    if (order.integration_id !== "foxgen" || order.entity !== "orders") continue;
    const id = customerExternalId(order.data);
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
