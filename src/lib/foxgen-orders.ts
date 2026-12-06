import { z } from "zod";
import type { Database, Json } from "@/integrations/supabase/types";
import { canonicalStatus, marketplaceData } from "./foxgen-marketplace";

export type FoxgenOrder = Database["public"]["Tables"]["store_records"]["Row"];
export const FOXGEN_STATUSES = [
  "awaiting_payment",
  "payment_submitted",
  "under_review",
  "awaiting_email",
  "payment_confirmed",
  "awaiting_fulfillment",
  "delivered",
  "rejected",
  "cancelled",
  "expired",
  "delayed",
  "refunded",
] as const;
export const FoxgenSearch = z.object({
  q: z.string().max(100).optional().catch(undefined),
  status: z
    .enum(["all", ...FOXGEN_STATUSES])
    .optional()
    .catch(undefined),
  payment: z
    .enum(["all", "pending", "review", "paid", "rejected", "refunded"])
    .optional()
    .catch(undefined),
  channel: z.enum(["all", "website", "bot"]).optional().catch(undefined),
  page: z.number().int().min(0).optional().catch(undefined),
  show_unpaid: z.boolean().optional().catch(undefined),
});
export type FoxgenFilters = z.infer<typeof FoxgenSearch>;
export const DeliveryFieldsSchema = z
  .object({
    account_email: z.string().trim().max(320).optional(),
    account_username: z.string().trim().max(200).optional(),
    account_number: z.string().trim().max(200).optional(),
    password: z.string().max(500).optional(),
    link: z.string().trim().max(2000).optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict()
  .refine(
    (fields) => Object.values(fields).some((value) => value?.trim()),
    "Enter delivery details.",
  );
export type DeliveryFields = z.infer<typeof DeliveryFieldsSchema>;
export const CustomerActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("message_customer"),
      customer_id: z.string().uuid(),
      order_id: z.string().uuid().optional(),
      message: z.string().trim().min(1).max(2000),
      channels: z
        .array(z.enum(["telegram", "email", "account"]))
        .min(1)
        .max(3),
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("adjust_wallet"),
      customer_id: z.string().uuid(),
      amount_usd: z
        .number()
        .finite()
        .refine((value) => value !== 0 && Math.abs(value) <= 100000),
      reason: z.string().trim().min(3).max(500),
      request_id: z.string().uuid(),
    })
    .strict(),
]);
export type CustomerAction = z.infer<typeof CustomerActionSchema>;
export const ActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("approve_and_deliver"),
      order_id: z.string().uuid(),
      fields: DeliveryFieldsSchema,
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("approve"),
      order_id: z.string().min(1).max(200),
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reject"),
      order_id: z.string().min(1).max(200),
      reason: z.string().trim().min(1).max(500),
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("add_fulfillment"),
      order_id: z.string().min(1).max(200),
      kind: z.enum(["link", "code", "instructions"]),
      content: z.string().trim().min(1).max(10000),
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("deliver_email"),
      order_id: z.string().min(1).max(200),
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("deliver_telegram"),
      order_id: z.string().min(1).max(200),
      request_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("request_info"),
      order_id: z.string().min(1).max(200),
      message: z.string().trim().min(1).max(2000),
      request_id: z.string().uuid(),
    })
    .strict(),
]);
export type FoxgenAction = z.infer<typeof ActionSchema>;
export type FoxgenActionInput = FoxgenAction extends infer Action
  ? Action extends FoxgenAction
    ? Omit<Action, "request_id">
    : never
  : never;
export function orderData(value: Json): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
export function text(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (Array.isArray(value)) return value.map(text).join(", ") || "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
export function timestamp(value: unknown): number | null {
  if (typeof value !== "string" || !value) return null;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : null;
}
export function slaMinutes(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 30;
}
export function deliveryClock(
  confirmedAt: unknown,
  sla: unknown,
  deliveredAt: unknown,
  now: number,
) {
  const confirmed = timestamp(confirmedAt);
  const delivered = timestamp(deliveredAt);
  if (confirmed === null) return null;
  const window = slaMinutes(sla) * 60000;
  if (delivered !== null) {
    if (delivered < confirmed) return null;
    const elapsed = delivered - confirmed;
    return {
      zone: elapsed > window ? "warning" : "success",
      label: `Delivered in ${Math.round(elapsed / 60000)} min`,
      overdue: false,
    } as const;
  }
  const remaining = confirmed + window - now;
  return {
    zone: remaining < 0 ? "danger" : remaining <= window / 2 ? "warning" : "success",
    label:
      remaining < 0
        ? `${Math.ceil(-remaining / 60000)} min overdue`
        : `${Math.ceil(remaining / 60000)} min remaining`,
    overdue: remaining < 0,
  } as const;
}
export function clockRunning(status: string) {
  return ["payment_confirmed", "awaiting_fulfillment", "delayed"].includes(canonicalStatus(status));
}
export function visibleStoreOrder(
  order: Pick<FoxgenOrder, "status" | "data">,
  showUnpaid = false,
): boolean {
  if (showUnpaid) return true;
  return (
    marketplaceData(order.data)["has_payment_proof"] === true ||
    canonicalStatus(order.status) !== "awaiting_payment"
  );
}
export function isBot(data: Record<string, unknown>) {
  return ["bot", "telegram"].includes(
    String(data["channel"] ?? data["source"] ?? "").toLowerCase(),
  );
}
export type DeliveryChannel = "telegram" | "email" | "account";
const SENT_DELIVERY_STATES = new Set(["sent", "delivered", "ok", "visible_in_my_orders"]);
export function isDeliveryChannelSent(status: string): boolean {
  return SENT_DELIVERY_STATES.has(status.toLowerCase());
}
export function orderDeliveryChannels(
  data: Record<string, unknown>,
  action?: FoxgenAction["action"],
): DeliveryChannel[] {
  if (action === "deliver_telegram") return ["telegram"];
  if (action === "deliver_email") return ["email", "account"];
  return isBot(data) ? ["telegram"] : ["email", "account"];
}
export function filterDeliveryOutcomes(
  outcomes: Record<string, string> | undefined,
  allowedChannels?: ReadonlyArray<DeliveryChannel>,
): Record<string, string> | undefined {
  if (!outcomes) return undefined;
  const entries = Object.entries(outcomes);
  if (!entries.length) return undefined;
  if (!allowedChannels || !allowedChannels.length) return outcomes;
  const allowed = new Set<string>(allowedChannels);
  const relevant = entries.filter(
    ([channel, status]) => allowed.has(channel) || isDeliveryChannelSent(status),
  );
  return relevant.length ? Object.fromEntries(relevant) : outcomes;
}
export function hasEmails(data: Record<string, unknown>) {
  return deliveryEmails(data).length > 0;
}
export function deliveryEmails(data: Record<string, unknown>): string[] {
  const raw = data["delivery_emails"];
  const values = Array.isArray(raw) ? raw : [raw];
  return [
    ...new Set(
      values.flatMap((value) =>
        typeof value === "string"
          ? value
              .split(/[,;\n]/)
              .map((email) => email.trim())
              .filter(Boolean)
          : [],
      ),
    ),
  ];
}
export function allowedAction(action: FoxgenAction["action"], order: FoxgenOrder): boolean {
  const d = marketplaceData(order.data);
  const status = canonicalStatus(order.status);
  if (action === "approve_and_deliver")
    return [
      "under_review",
      "payment_submitted",
      "awaiting_email",
      "payment_confirmed",
      "awaiting_fulfillment",
    ].includes(status);
  if (action === "reject")
    return (
      ["under_review", "payment_submitted"].includes(status) ||
      (status === "awaiting_email" &&
        timestamp(d["confirmed_at"]) === null &&
        d["stock_consumed"] !== true)
    );
  if (action === "approve") return ["under_review", "payment_submitted"].includes(status);
  if (action === "request_info")
    return !["delivered", "rejected", "cancelled", "expired", "refunded"].includes(status);
  const approved =
    ["payment_confirmed", "awaiting_fulfillment", "awaiting_email", "delayed"].includes(status) &&
    timestamp(d["confirmed_at"]) !== null;
  if (action === "add_fulfillment") return approved;
  if (!approved || d["has_fulfillment"] !== true) return false;
  return action === "deliver_email" ? !isBot(d) && hasEmails(d) : isBot(d) || !!d["telegram_user_id"];
}
export function foxgenMetrics(orders: FoxgenOrder[], now: number) {
  let overdue = 0,
    total = 0,
    delivered = 0;
  let lastReceived: string | null = null;
  for (const o of orders) {
    const d = marketplaceData(o.data);
    const clock = deliveryClock(
      d["confirmed_at"],
      d["shop_delivery_sla_minutes"],
      d["delivered_at"],
      now,
    );
    if (clockRunning(o.status) && clock?.overdue && timestamp(d["delivered_at"]) === null)
      overdue++;
    const at = timestamp(d["delivered_at"]),
      confirmed = timestamp(d["confirmed_at"]);
    if (
      at !== null &&
      confirmed !== null &&
      at >= confirmed &&
      at >= now - 7 * 86400000 &&
      at <= now
    ) {
      total += (at - confirmed) / 60000;
      delivered++;
    }
    if ((timestamp(o.received_at) ?? 0) > (timestamp(lastReceived) ?? 0))
      lastReceived = o.received_at;
  }
  return { overdue, averageMinutes: delivered ? total / delivered : null, delivered, lastReceived };
}
