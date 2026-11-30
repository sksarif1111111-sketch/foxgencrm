import { describe, expect, it } from "vitest";
import { deliveryEmails, orderData, type FoxgenOrder } from "./foxgen-orders";
import { recentCustomerDeliveryEmails } from "./foxgen-customers";

const member = {
  external_id: "member-1",
  data: { delivery_emails: ["snapshot@example.test"], email: "account@example.test" },
};
const order = (
  external_id: string,
  email: string,
  created_at: string,
  customer = "member-1",
): FoxgenOrder => ({
  external_id,
  data: { delivery_emails: [email], customer_external_id: customer, created_at },
  entity: "orders",
  integration_id: "foxgen",
  name: external_id,
  status: "delivered",
  amount: 10,
  currency: "USD",
  source_updated_at: "2026-11-30T12:00:00Z",
  received_at: "2026-11-30T12:00:00Z",
});
describe("Store delivery email identity", () => {
  it("shows order delivery emails, never login email or credential account_email", () => {
    expect(
      deliveryEmails({
        delivery_emails: ["recent@example.test", " second@example.test ", "recent@example.test"],
        customer_email: "login@example.test",
        account_email: "product@example.test",
      }),
    ).toEqual(["recent@example.test", "second@example.test"]);
  });
  it("handles string delivery_emails and treats missing or blank addresses as absent", () => {
    expect(deliveryEmails({ delivery_emails: "first@example.test, second@example.test" })).toEqual([
      "first@example.test",
      "second@example.test",
    ]);
    expect(
      deliveryEmails({ delivery_emails: [" ", null], customer_email: "login@example.test" }),
    ).toEqual([]);
    expect(deliveryEmails({})).toEqual([]);
  });
  it("highlights the most recent exact-member order email, not another customer's email", () => {
    expect(
      recentCustomerDeliveryEmails(member, [
        order("old", "old@example.test", "2026-11-28T10:00:00Z"),
        order("new", "recent@example.test", "2026-11-30T10:00:00Z"),
        order("other", "other@example.test", "2026-11-30T11:00:00Z", "member-10"),
      ]),
    ).toEqual(["recent@example.test"]);
  });
  it("uses the member delivery snapshot only for the profile, not to fill an order without email", () => {
    expect(recentCustomerDeliveryEmails(member, [])).toEqual(["snapshot@example.test"]);
    expect(deliveryEmails(orderData({ customer_external_id: "member-1" }))).toEqual([]);
  });
});
