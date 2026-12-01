import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
  createRootRoute,
} from "@tanstack/react-router";
import { Route as OrderRoute } from "./foxgen-orders.$id";
import type { FoxgenOrder } from "@/lib/foxgen-orders";

const mocks = vi.hoisted(() => ({ order: vi.fn(), proof: vi.fn(), action: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/foxgen.functions", () => ({
  getFoxgenOrder: mocks.order,
  getFoxgenPaymentProof: mocks.proof,
  operateFoxgenOrder: mocks.action,
  operateFoxgenCustomer: mocks.action,
  getFoxgenOrderActivity: vi.fn().mockResolvedValue({ payments: [], refunds: [] }),
  getFoxgenCustomers: vi.fn(),
  getFoxgenCustomer: vi.fn(),
  getFoxgenMetrics: vi.fn(),
  getFoxgenOrders: vi.fn(),
  getFoxgenConnection: vi.fn(),
  getFoxgenWorkspace: vi.fn(),
  getFoxgenTodayMembers: vi.fn(),
}));
vi.mock("@/components/crm/FoxgenOrderActivity", () => ({ FoxgenOrderActivity: () => null }));

// Use the same ID for order and customer to cover all three formerly colliding siblings.
const id = "b9991bde-8d84-443f-9227-a889e18f6dfd";
const order: FoxgenOrder = {
  integration_id: "foxgen",
  entity: "orders",
  external_id: id,
  name: "Test order",
  status: "under_review",
  amount: 10,
  currency: "USD",
  data: {
    channel: "telegram",
    customer_external_id: id,
    has_payment_proof: true,
    transaction_id: "123456789012",
    payment_method: "UPI",
    proof_submitted_at: "2026-12-01T10:00:00Z",
  },
  received_at: "2026-12-01T10:00:00Z",
  source_updated_at: "2026-12-01T10:00:00Z",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.mockResolvedValue(order);
  mocks.proof.mockResolvedValue({ ok: true, mime: "image/png", base64: "aGVsbG8=" });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  URL.createObjectURL = vi.fn(() => "blob:private-test-proof");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("real order route evidence reconciliation", () => {
  it("keeps one evidence card across five refetches and opens a resettable popup", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const root = createRootRoute();
    // File routes receive their path from the generated tree in the app.
    // Supply that wiring here without replacing the route's component or loader.
    Object.assign(OrderRoute.options, { path: "/foxgen-orders/$id", getParentRoute: () => root });
    const route = OrderRoute;
    const router = createRouter({
      routeTree: root.addChildren([route]),
      context: { queryClient: client },
      history: createMemoryHistory({ initialEntries: [`/foxgen-orders/${id}`] }),
    });
    render(
      <QueryClientProvider client={client}>
        <Suspense fallback="Loading">
          <RouterProvider router={router} />
        </Suspense>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: /^Payment evidence$/ });
    await screen.findByRole("button", { name: "Enlarge payment screenshot" });
    for (let version = 1; version <= 5; version++) {
      const next = { ...order, source_updated_at: `2026-12-01T10:0${version}:00Z` };
      mocks.order.mockResolvedValue(next);
      await act(async () => {
        await client.refetchQueries({ queryKey: ["foxgen", "detail", id] });
      });
      expect(client.getQueryData(["foxgen", "detail", id])).toEqual(next);
      expect(screen.getAllByRole("heading", { name: /^Payment evidence$/ })).toHaveLength(1);
    }
    expect(
      [...errors.mock.calls, ...warnings.mock.calls].some((args) =>
        args.some((arg) => /same key|duplicate.key|unique.*key/i.test(String(arg))),
      ),
    ).toBe(false);
    expect(mocks.proof).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Enlarge payment screenshot" }));
    const popup = await screen.findByRole("dialog", { name: /Payment screenshot/ });
    expect(
      within(popup).getByRole("img", { name: "Customer-submitted payment screenshot" }),
    ).toBeInTheDocument();
    fireEvent.click(within(popup).getByRole("button", { name: "Zoom in" }));
    expect(within(popup).getByText("125%")).toBeInTheDocument();
    fireEvent.click(within(popup).getByRole("button", { name: /^Close$/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "View payment screenshot" }));
    expect(within(await screen.findByRole("dialog")).getByText("100%")).toBeInTheDocument();
    client.clear();
  });
});
