import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAnnouncementAudience, sendAnnouncement } from "./announcements.functions";

const mocks = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware() {
      return this;
    },
    inputValidator() {
      return this;
    },
    handler(fn: unknown) {
      return fn;
    },
  }),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./foxgen-actions.server", () => ({ callFoxgenAction: mocks.action }));

const requestId = "c9991bde-8d84-443f-9227-a889e18f6dfd";
const announcementInput = { message: "A real owner announcement", request_id: requestId };
const counts = {
  eligible_count: 260,
  sent_count: 245,
  blocked_count: 12,
  failed_count: 3,
};

function ownerContext(
  admin = true,
  claim: Record<string, unknown> = { ok: true, status: "sending" },
) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "has_role") return { data: admin, error: null };
    if (name === "begin_crm_announcement") return { data: claim, error: null };
    if (name === "complete_crm_announcement") return { data: { ok: true }, error: null };
    if (name === "fail_crm_announcement") return { data: true, error: null };
    throw new Error(`Unexpected RPC ${name}`);
  });
  return { userId: "owner-id", supabase: { rpc } };
}

type Context = ReturnType<typeof ownerContext>;
const callSend = sendAnnouncement as unknown as (input: {
  data: typeof announcementInput;
  context: Context;
}) => Promise<Record<string, unknown>>;
const callAudience = getAnnouncementAudience as unknown as (input: {
  context: Context;
}) => Promise<Record<string, unknown>>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.action.mockResolvedValue({ ok: true, ...counts });
});

describe("owner-only Store announcements", () => {
  it("denies a non-owner before any Store call or announcement claim", async () => {
    const context = ownerContext(false);
    expect((await callSend({ data: announcementInput, context }))["ok"]).toBe(false);
    expect(mocks.action).not.toHaveBeenCalled();
    expect(context.supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it("allows two distinct announcements immediately without a daily or minute cooldown", async () => {
    const context = ownerContext();
    expect((await callSend({ data: announcementInput, context }))["ok"]).toBe(true);
    const nextInput = {
      message: "A second immediate announcement",
      request_id: "a9991bde-8d84-443f-9227-a889e18f6dfd",
    };
    expect((await callSend({ data: nextInput, context }))["ok"]).toBe(true);
    expect(mocks.action).toHaveBeenCalledTimes(2);
    expect(mocks.action).toHaveBeenLastCalledWith({
      action: "broadcast_announcement",
      ...nextInput,
    });
  });

  it("sends once with a stable idempotency key and stores the real aggregate result", async () => {
    const context = ownerContext();
    expect(await callSend({ data: announcementInput, context })).toEqual({
      ok: true,
      eligibleCount: 260,
      sentCount: 245,
      blockedCount: 12,
      failedCount: 3,
    });
    expect(mocks.action).toHaveBeenCalledWith({
      action: "broadcast_announcement",
      message: announcementInput.message,
      request_id: requestId,
    });
    expect(context.supabase.rpc).toHaveBeenCalledWith("complete_crm_announcement", {
      _request_id: requestId,
      _eligible_count: 260,
      _sent_count: 245,
      _blocked_count: 12,
      _failed_count: 3,
    });
  });

  it("does not repeat a broadcast whose idempotent result is already complete", async () => {
    const context = ownerContext(true, { ok: true, status: "sent", ...counts });
    expect(await callSend({ data: announcementInput, context })).toMatchObject({
      ok: true,
      alreadyComplete: true,
      sentCount: 245,
    });
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("keeps an ambiguous network result retryable with the same request instead of a new send", async () => {
    mocks.action.mockResolvedValue({
      ok: false,
      error:
        "Could not reach the store. The action may have reached it; check before trying again.",
    });
    const context = ownerContext();
    expect(await callSend({ data: announcementInput, context })).toMatchObject({
      ok: false,
      retryable: true,
    });
    expect(context.supabase.rpc).not.toHaveBeenCalledWith("fail_crm_announcement", {
      _request_id: requestId,
    });
  });

  it("uses a read-only Store dry run to obtain the eligible audience", async () => {
    mocks.action.mockResolvedValue({
      ok: true,
      eligible_count: 245,
      blocked_count: 12,
      opted_out_count: 4,
      broadcasts_enabled: true,
    });
    const context = ownerContext();
    expect(await callAudience({ context })).toEqual({
      ok: true,
      eligibleCount: 245,
      blockedCount: 12,
      optedOutCount: 4,
      broadcastsEnabled: true,
    });
    expect(mocks.action).toHaveBeenCalledWith(
      expect.objectContaining({ action: "broadcast_announcement", dry_run: true }),
    );
  });

  it("completes and records 24/7 queued and delivering Store responses", async () => {
    mocks.action.mockResolvedValue({
      ok: true,
      status: "queued",
      eligible_count: 899,
      blocked_count: 31,
      opted_out_count: 20,
    });
    const context = ownerContext();
    expect(await callSend({ data: announcementInput, context })).toEqual({
      ok: true,
      delivering: true,
      eligibleCount: 899,
      sentCount: 0,
      blockedCount: 0,
      failedCount: 0,
    });
    expect(context.supabase.rpc).toHaveBeenCalledWith("complete_crm_announcement", {
      _request_id: requestId,
      _eligible_count: 899,
      _sent_count: 0,
      _blocked_count: 0,
      _failed_count: 0,
    });

    mocks.action.mockResolvedValue({
      ok: true,
      delivering: true,
      eligible_count: 899,
    });
    expect(await callSend({ data: announcementInput, context })).toEqual({
      ok: true,
      delivering: true,
      eligibleCount: 899,
      sentCount: 0,
      blockedCount: 0,
      failedCount: 0,
    });
  });
});
