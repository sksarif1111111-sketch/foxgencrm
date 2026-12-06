import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FoxgenRejectOrder } from "./FoxgenRejectOrder";
import type { FoxgenOrder } from "@/lib/foxgen-orders";

const mocks = vi.hoisted(() => ({ operate: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/foxgen.functions", () => ({ operateFoxgenOrder: mocks.operate }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
const order: FoxgenOrder = {
  integration_id: "foxgen",
  entity: "orders",
  external_id: "FG-001069",
  name: "Order",
  status: "awaiting_email",
  data: { channel: "telegram" },
  amount: 10,
  currency: "USD",
  source_updated_at: "2026-12-02T10:00:00Z",
  received_at: "2026-12-02T10:00:00Z",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.invalidate.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function review(reason = "Payment not received") {
  fireEvent.click(screen.getByRole("button", { name: /^Reject$/ }));
  fireEvent.change(screen.getByLabelText("Rejection reason"), { target: { value: reason } });
  fireEvent.click(screen.getByRole("button", { name: "Review rejection" }));
}
describe("Store rejection safeguards", () => {
  it("sends a Telegram review rejection and its exact reason only after confirmation", async () => {
    const rejected = vi.fn();
    mocks.operate.mockResolvedValue({ ok: true });
    render(<FoxgenRejectOrder order={order} onRejected={rejected} />);
    review();
    expect(mocks.operate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Reject" }));
    await waitFor(() => expect(rejected).toHaveBeenCalledOnce());
    expect(mocks.operate).toHaveBeenCalledWith({
      data: {
        action: "reject",
        order_id: "FG-001069",
        reason: "Payment not received",
        request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      },
    });
  });
  it("cancel never rejects an order", () => {
    render(<FoxgenRejectOrder order={order} onRejected={vi.fn()} />);
    review();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.operate).not.toHaveBeenCalled();
  });
  it("keeps failures unacknowledged and reuses the request ID on retry", async () => {
    const rejected = vi.fn();
    mocks.operate
      .mockResolvedValueOnce({ ok: false, error: "Still processing" })
      .mockResolvedValueOnce({ ok: true });
    render(<FoxgenRejectOrder order={order} onRejected={rejected} />);
    review("Wrong transaction ID");
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Reject" }));
    await screen.findByRole("alert");
    expect(rejected).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Reject" }));
    await waitFor(() => expect(rejected).toHaveBeenCalledOnce());
    expect(mocks.operate.mock.calls[1]).toEqual(mocks.operate.mock.calls[0]);
  });
  it("blocks offline rejection without discarding the reason", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<FoxgenRejectOrder order={order} onRejected={vi.fn()} />);
    review();
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Reject" }));
    expect(mocks.operate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
  it("explains Telegram chat notification for bot orders and email + store account for website orders in plain English", () => {
    const view = render(<FoxgenRejectOrder order={order} onRejected={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/ }));
    expect(screen.getByText(/via Telegram chat/i)).toBeInTheDocument();
    expect(screen.getByText(/plain English/i)).toBeInTheDocument();
    view.unmount();

    const webOrder: FoxgenOrder = {
      ...order,
      status: "under_review",
      data: { channel: "website", delivery_emails: ["buyer@example.test"] },
    };
    render(<FoxgenRejectOrder order={webOrder} onRejected={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/ }));
    expect(screen.getByText(/via email and store account/i)).toBeInTheDocument();
    expect(screen.getByText(/plain English/i)).toBeInTheDocument();
  });
});
