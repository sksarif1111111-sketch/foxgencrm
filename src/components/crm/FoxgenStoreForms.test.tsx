import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FoxgenDeliveryForm } from "./FoxgenDeliveryForm";
import { FoxgenCustomerActions } from "./FoxgenCustomerActions";
import { EmailDeliveryButton } from "./DeliveryEmail";
import type { FoxgenOrder } from "@/lib/foxgen-orders";

const mocks = vi.hoisted(() => ({ operate: vi.fn(), customer: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/foxgen.functions", () => ({
  operateFoxgenOrder: mocks.operate,
  operateFoxgenCustomer: mocks.customer,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
const id = "b9991bde-8d84-443f-9227-a889e18f6dfd";
const order: FoxgenOrder = {
  integration_id: "foxgen",
  entity: "orders",
  external_id: id,
  status: "under_review",
  data: { channel: "telegram" },
  name: "Order",
  amount: 10,
  currency: "USD",
  received_at: "2026-11-25T10:00:00Z",
  source_updated_at: "2026-11-25T10:00:00Z",
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  mocks.invalidate.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("Store form action safeguards", () => {
  it("blocks offline delivery without losing temporary owner fields", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    render(<FoxgenDeliveryForm order={order} verified onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-offline-check" },
    });
    online.mockReturnValue(false);
    fireEvent(window, new Event("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    expect(mocks.operate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toHaveValue("temporary-offline-check");
    online.mockReturnValue(true);
    fireEvent(window, new Event("online"));
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    expect(screen.getByRole("button", { name: "Confirm & Deliver" })).toBeEnabled();
    expect(mocks.operate).not.toHaveBeenCalled();
  });
  it("sends the exact Store order email action only after confirmation", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const emailOrder = {
      ...order,
      status: "payment_confirmed",
      data: {
        delivery_emails: ["recent@example.test"],
        customer_email: "login@example.test",
        confirmed_at: "2026-11-25T10:00:00Z",
        has_fulfillment: true,
      },
    };
    render(<EmailDeliveryButton order={emailOrder} disabled={false} busy={false} onSend={send} />);
    fireEvent.click(screen.getByRole("button", { name: "Deliver via Email" }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Send Email" }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({ action: "deliver_email", order_id: id }),
    );
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("cancel and missing delivery_emails never send an email action", () => {
    const send = vi.fn();
    const emailOrder = {
      ...order,
      status: "payment_confirmed",
      data: {
        delivery_emails: ["recent@example.test"],
        confirmed_at: "2026-11-25T10:00:00Z",
        has_fulfillment: true,
      },
    };
    const view = render(
      <EmailDeliveryButton order={emailOrder} disabled={false} busy={false} onSend={send} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Deliver via Email" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(send).not.toHaveBeenCalled();
    view.rerender(
      <EmailDeliveryButton
        order={{
          ...emailOrder,
          data: {
            customer_email: "login@example.test",
            confirmed_at: "2026-11-25T10:00:00Z",
            has_fulfillment: true,
          },
        }}
        disabled={false}
        busy={false}
        onSend={send}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Deliver via Email" }));
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps the product credential email separate from Store delivery recipients", async () => {
    mocks.operate.mockResolvedValue({ ok: true, delivery: { email: "sent", account: "sent" } });
    const emailOrder = {
      ...order,
      data: {
        channel: "website",
        delivery_emails: ["recent@example.test"],
        customer_email: "login@example.test",
      },
    };
    render(<FoxgenDeliveryForm order={emailOrder} verified onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Account email/Gmail"), {
      target: { value: "product@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    expect(mocks.operate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(mocks.operate).toHaveBeenCalledTimes(1));
    expect(mocks.operate.mock.calls[0]?.[0].data).toMatchObject({
      action: "approve_and_deliver",
      order_id: id,
      fields: { account_email: "product@example.test", password: "temporary-test-password" },
    });
    expect(mocks.operate.mock.calls[0]?.[0].data).not.toHaveProperty("delivery_emails");
  });
  it("does not send delivery fields before confirmation, and cancel sends nothing", () => {
    render(<FoxgenDeliveryForm order={order} verified onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    expect(mocks.operate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.operate).not.toHaveBeenCalled();
  });
  it("clears delivery fields after a successful send without persisting them in query data", async () => {
    mocks.operate.mockResolvedValue({ ok: true, delivery: { telegram: "sent" } });
    const delivered = vi.fn();
    render(<FoxgenDeliveryForm order={order} verified onDelivered={delivered} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(delivered).toHaveBeenCalledTimes(1));
    expect(mocks.operate.mock.calls[0]?.[0].data.fields).toEqual({
      password: "temporary-test-password",
    });
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["foxgen"] });
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByText("Telegram: sent")).toBeTruthy();
  });
  it("never shows missing-email warnings on Telegram bot orders and renders channel badges from channels responses", async () => {
    mocks.operate.mockResolvedValue({ ok: true, channels: { telegram: "sent" } });
    const delivered = vi.fn();
    render(<FoxgenDeliveryForm order={order} verified onDelivered={delivered} />);
    expect(screen.queryByText(/No email provided/i)).toBeNull();
    expect(
      screen.getByText(
        /credentials will be sent directly to the customer's Telegram bot chat, followed by the automated thank-you note/i,
      ),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    expect(screen.queryByText(/No email provided/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(delivered).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Telegram: sent")).toBeTruthy();
  });
  it("renders Email: sent badge when Store confirms website delivery via channels", async () => {
    mocks.operate.mockResolvedValue({ ok: true, channels: { email: "sent" } });
    const delivered = vi.fn();
    const webOrder = {
      ...order,
      data: { channel: "website", delivery_emails: ["buyer@example.test"] },
    };
    render(<FoxgenDeliveryForm order={webOrder} verified onDelivered={delivered} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(delivered).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Email: sent")).toBeTruthy();
  });
  it("preserves the same delivery request and credentials after a channel failure", async () => {
    mocks.operate.mockResolvedValue({
      ok: false,
      code: "NOT_DELIVERED",
      error: "Delivery failed (Telegram: bot blocked)",
      delivery: { telegram: "bot_blocked" },
    });
    const delivered = vi.fn();
    render(<FoxgenDeliveryForm order={order} verified onDelivered={delivered} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry same request" }));
    await waitFor(() => expect(mocks.operate).toHaveBeenCalledTimes(2));
    expect(mocks.operate.mock.calls[1]?.[0].data.request_id).toBe(
      mocks.operate.mock.calls[0]?.[0].data.request_id,
    );
    expect(delivered).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toHaveValue("temporary-test-password");
  });
  it("hides Telegram channel failures on website orders and explains missing Store email setup", async () => {
    mocks.operate.mockResolvedValue({
      ok: false,
      code: "DELIVERY_FAILED",
      error: "Delivery failed (Email: email provider not configured)",
      delivery: { telegram: "no telegram", email: "email provider not configured" },
    });
    const webOrder = {
      ...order,
      data: {
        channel: "website",
        delivery_emails: ["bhuneshwersingh05@gmail.com"],
      },
    };
    render(<FoxgenDeliveryForm order={webOrder} verified onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() =>
      expect(screen.getAllByText("Email: email provider not configured").length).toBeGreaterThan(0),
    );
    expect(screen.queryByText(/Telegram: no telegram/i)).toBeNull();
    expect(
      screen.getAllByText(/Email sending is not set up in the Store project yet/i).length,
    ).toBeGreaterThan(0);
  });
  it("refreshes a definitive state conflict while retaining credentials, then creates a new reviewed request", async () => {
    mocks.operate.mockResolvedValue({
      ok: false,
      code: "ORDER_STATE_CONFLICT",
      error: "Order is awaiting_email",
    });
    render(<FoxgenDeliveryForm order={order} verified onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["foxgen"] }));
    expect(screen.getByLabelText("Password")).toHaveValue("temporary-test-password");
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(mocks.operate).toHaveBeenCalledTimes(2));
    expect(mocks.operate.mock.calls[1]?.[0].data.request_id).not.toBe(
      mocks.operate.mock.calls[0]?.[0].data.request_id,
    );
  });
  it("blocks delivery until the owner verifies payment", () => {
    render(<FoxgenDeliveryForm order={order} verified={false} onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    expect(mocks.operate).not.toHaveBeenCalled();
  });
  it("does not mark Telegram delivery complete from a Store account receipt alone", async () => {
    mocks.operate.mockResolvedValue({
      ok: true,
      delivery: { telegram: "bot_blocked", account: "visible_in_my_orders" },
    });
    const delivered = vi.fn();
    render(<FoxgenDeliveryForm order={order} verified onDelivered={delivered} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    await waitFor(() => expect(mocks.operate).toHaveBeenCalledTimes(1));
    expect(delivered).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toHaveValue("temporary-test-password");
  });
  it("reuses the exact request after an ambiguous error instead of creating another delivery", async () => {
    mocks.operate
      .mockResolvedValueOnce({ ok: false, error: "Interrupted" })
      .mockResolvedValueOnce({ ok: true });
    render(<FoxgenDeliveryForm order={order} verified onDelivered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "temporary-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve & Deliver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Deliver" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry same request" }));
    await waitFor(() => expect(mocks.operate).toHaveBeenCalledTimes(2));
    expect(mocks.operate.mock.calls[0]?.[0].data.request_id).toBe(
      mocks.operate.mock.calls[1]?.[0].data.request_id,
    );
  });
  it("requires confirmation before changing the wallet and sends amount and reason", async () => {
    mocks.customer.mockResolvedValue({ ok: true, balance_usd: 7 });
    render(<FoxgenCustomerActions customerId={id} data={{ channel: "telegram" }} wallet />);
    fireEvent.click(screen.getByRole("button", { name: "Adjust wallet" }));
    fireEvent.change(screen.getByLabelText("Amount (USD; negative to deduct)"), {
      target: { value: "-5" },
    });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Owner correction" } });
    fireEvent.click(screen.getByRole("button", { name: "Review adjustment" }));
    expect(mocks.customer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and send" }));
    await waitFor(() => expect(mocks.customer).toHaveBeenCalledTimes(1));
    expect(mocks.customer.mock.calls[0]?.[0].data).toMatchObject({
      action: "adjust_wallet",
      customer_id: id,
      amount_usd: -5,
      reason: "Owner correction",
    });
  });
  it("sends a customer message only to selected Telegram, Email and Account channels", async () => {
    mocks.customer.mockResolvedValue({
      ok: true,
      channels: { telegram: "sent", email: "sent", account: "sent" },
    });
    const receipt = vi.fn();
    render(
      <FoxgenCustomerActions customerId={id} data={{ channel: "telegram" }} onMessage={receipt} />,
    );
    fireEvent.change(screen.getByLabelText("Message customer"), {
      target: { value: "Payment review update" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "email" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "account" }));
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(mocks.customer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and send" }));
    await waitFor(() => expect(receipt).toHaveBeenCalledTimes(1));
    expect(mocks.customer.mock.calls[0]?.[0].data).toMatchObject({
      action: "message_customer",
      customer_id: id,
      message: "Payment review update",
      channels: ["telegram", "email", "account"],
    });
    expect(screen.getByLabelText("Message customer")).toHaveValue("");
  });
});
