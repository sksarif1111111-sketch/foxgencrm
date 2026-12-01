import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRouter,
  RouterProvider,
  createMemoryHistory,
  Outlet,
} from "@tanstack/react-router";

const id = "f5d4d0a7-8ec5-4c9b-af58-01ad67cc33e2";
let version = 0;
const order = () => ({
  integration_id: "foxgen",
  entity: "orders",
  external_id: id,
  name: "Order",
  status: "under_review",
  amount: 499,
  currency: "INR",
  received_at: "2026-12-01T16:28:00Z",
  source_updated_at: `2026-12-01T16:29:${String(version).padStart(2, "0")}Z`,
  data: {
    order_number: "FG-001058",
    channel: "website",
    payment_reference: "T2611301905484926146639",
    has_payment_proof: true,
    payment_method_name: "UPI",
    proof_submitted_at: "2026-12-01T16:28:00Z",
    delivery_emails: ["a@b.c"],
  },
});
const fn = (impl: (...args: unknown[]) => unknown) => vi.fn(impl);
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/foxgen.functions", () => ({
  getFoxgenOrder: fn(async () => order()),
  getFoxgenOrderActivity: fn(async () => []),
  getFoxgenPaymentProof: fn(async () => ({ ok: true, mime: "image/png", base64: "iVBORw0KGgo=" })),
  operateFoxgenOrder: fn(async () => ({ ok: true })),
  operateFoxgenCustomer: fn(async () => ({ ok: true })),
  getFoxgenWorkspace: fn(async () => ({})),
  getFoxgenTodayMembers: fn(async () => []),
  getFoxgenCustomers: fn(async () => ({ rows: [], count: 0 })),
  getFoxgenCustomer: fn(async () => null),
  getFoxgenOrders: fn(async () => ({ rows: [], count: 0 })),
  getFoxgenConnection: fn(async () => ({})),
  getFoxgenMetrics: fn(async () => ({})),
}));

describe("FoxGen order page payment evidence", () => {
  it("renders one evidence card across refreshes and opens the screenshot in a popup", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    globalThis.URL.createObjectURL = () => "blob:x";
    globalThis.URL.revokeObjectURL = () => {};
    const { Route } = await import("@/routes/_authenticated/foxgen-orders.$id");
    const qc = new QueryClient();
    const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
      component: () => <Outlet />,
    });
    (Route as unknown as { update: (o: object) => void }).update({
      id: "/foxgen-orders/$id",
      path: "/foxgen-orders/$id",
      getParentRoute: () => root,
    });
    const router = createRouter({
      routeTree: root.addChildren([Route as never]),
      history: createMemoryHistory({ initialEntries: [`/foxgen-orders/${id}`] }),
      context: { queryClient: qc },
    });
    render(
      <QueryClientProvider client={qc}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByText("Payment evidence").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    for (let i = 1; i <= 5; i++) {
      version = i;
      await act(async () => {
        await qc.invalidateQueries();
      });
      await new Promise((r) => setTimeout(r, 50));
    }
    const headings = Array.from(document.querySelectorAll("h2")).filter(
      (h) => h.textContent === "Payment evidence",
    );
    expect(headings).toHaveLength(1);
    const thumb = await screen.findByRole("button", {
      name: "Open payment screenshot full screen",
    });
    fireEvent.click(thumb);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByAltText("Customer-submitted payment screenshot")).toBeTruthy();
  }, 20000);
});
