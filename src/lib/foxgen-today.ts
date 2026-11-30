import { marketplaceData, canonicalStatus } from "./foxgen-marketplace";
import { timestamp, type FoxgenOrder } from "./foxgen-orders";
import { workspaceOrders } from "./foxgen-workspace";

export function isToday(value: unknown, now: number) {
  const at = timestamp(value);
  if (at === null) return false;
  const date = new Date(at);
  const today = new Date(now);
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  );
}

export function todayStore(orders: FoxgenOrder[], members: FoxgenOrder[], now: number) {
  const storeOrders = orders.filter(
    (order) => order.integration_id === "foxgen" && order.entity === "orders",
  );
  const delivered = storeOrders.filter(
    (order) =>
      canonicalStatus(order.status) === "delivered" &&
      isToday(marketplaceData(order.data)["delivered_at"], now),
  );
  const revenue = { INR: 0, USD: 0 };
  for (const order of delivered) {
    if (order.amount === null || !Number.isFinite(order.amount)) continue;
    if (order.currency === "INR" || order.currency === "USD")
      revenue[order.currency] += order.amount;
  }
  const customers = members.filter((member) => {
    if (member.integration_id !== "foxgen" || member.entity !== "customers") return false;
    const d = marketplaceData(member.data);
    return isToday(
      d["joined_at"] ?? d["registered_at"] ?? d["registration_date"] ?? d["created_at"],
      now,
    );
  });
  return { review: workspaceOrders(storeOrders, now).review, delivered, revenue, customers };
}

export function orderCoupon(data: FoxgenOrder["data"]) {
  const value = marketplaceData(data)["coupon_code"];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
