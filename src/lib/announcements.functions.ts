import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { callFoxgenAction } from "./foxgen-actions.server";
import { AnnouncementInputSchema, type AnnouncementCounts } from "./announcements";

type CountRecord = Record<string, unknown>;

function objectValue(value: unknown): CountRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as CountRecord)
    : null;
}

function countValue(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10000000
    ? value
    : null;
}

function resultCounts(value: CountRecord): AnnouncementCounts | null {
  const eligibleCount = countValue(value["eligible_count"]);
  const sentCount = countValue(value["sent_count"]);
  const blockedCount = countValue(value["blocked_count"]);
  const failedCount = countValue(value["failed_count"]);
  if (eligibleCount === null || sentCount === null || blockedCount === null || failedCount === null)
    return null;
  return { eligibleCount, sentCount, blockedCount, failedCount };
}

async function isOwner(
  supabase: Pick<SupabaseClient<Database>, "rpc">,
  userId: string,
): Promise<boolean> {
  const role = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  return !role.error && role.data === true;
}

export const getAnnouncementAudience = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isOwner(context.supabase, context.userId)))
      return { ok: false as const, error: "Only the owner can view the broadcast audience." };
    const result = await callFoxgenAction({
      action: "broadcast_announcement",
      message: "Audience availability check",
      dry_run: true,
      request_id: crypto.randomUUID(),
    });
    const eligibleCount = result.ok ? countValue(result.eligible_count) : null;
    if (!result.ok || eligibleCount === null)
      return {
        ok: false as const,
        error: result.ok
          ? "The Store did not return an audience count. Add the broadcast action before sending."
          : result.error,
      };
    return {
      ok: true as const,
      eligibleCount,
      blockedCount: countValue(result.blocked_count) ?? 0,
      optedOutCount: countValue(result.opted_out_count) ?? 0,
      broadcastsEnabled: result.broadcasts_enabled ?? true,
      quietHours: result.quiet_hours ?? false,
    };
  });

export const getAnnouncements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isOwner(context.supabase, context.userId))) throw new Error("Forbidden");
    const history = await context.supabase
      .from("crm_announcements")
      .select(
        "id,request_id,message,sent_at,sent_count,blocked_count,failed_count,eligible_count,status,sent_by_admin",
      )
      .order("sent_at", { ascending: false })
      .limit(50);
    if (history.error) throw new Error("Could not load announcement history.");
    return { rows: history.data ?? [] };
  });

export const sendAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => AnnouncementInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!(await isOwner(context.supabase, context.userId)))
      return { ok: false as const, error: "Only the owner can send announcements." };

    const claim = await context.supabase.rpc("begin_crm_announcement", {
      _request_id: data.request_id,
      _message: data.message,
    });
    const claimBody = objectValue(claim.data);
    if (claim.error || !claimBody)
      return { ok: false as const, error: "Could not start the announcement. Try again." };
    if (claimBody["ok"] !== true) {
      const code = typeof claimBody["code"] === "string" ? claimBody["code"] : undefined;
      const nextAvailableAt =
        typeof claimBody["next_available_at"] === "string"
          ? claimBody["next_available_at"]
          : undefined;
      return {
        ok: false as const,
        ...(code ? { code } : {}),
        ...(nextAvailableAt ? { nextAvailableAt } : {}),
        error:
          code === "ANNOUNCEMENT_RATE_LIMIT"
            ? "The Store still has a broadcast waiting period. Remove it in the Store to send at any time."
            : code === "REQUEST_IN_PROGRESS"
              ? "Another announcement is still being processed. Retry it from history."
              : code === "MESSAGE_CHANGED"
                ? "This request ID belongs to a different message. Start a new announcement."
                : code === "INVALID_MESSAGE"
                  ? "Enter a message between 1 and 1000 characters."
                  : "Only the owner can send announcements.",
      };
    }

    if (claimBody["status"] === "sent") {
      const counts = resultCounts(claimBody);
      if (counts) {
        const delivering =
          counts.eligibleCount > 0 &&
          counts.sentCount === 0 &&
          counts.blockedCount === 0 &&
          counts.failedCount === 0;
        return {
          ok: true as const,
          ...counts,
          alreadyComplete: true,
          ...(delivering ? { delivering: true as const } : {}),
        };
      }
    }

    const result = await callFoxgenAction({
      action: "broadcast_announcement",
      message: data.message,
      request_id: data.request_id,
    });
    if (!result.ok) {
      const ambiguous =
        result.code === "REQUEST_IN_PROGRESS" || result.error.includes("may have reached");
      if (!ambiguous)
        await context.supabase.rpc("fail_crm_announcement", { _request_id: data.request_id });
      return { ...result, retryable: true };
    }

    const isDelivering = result.status === "sending" || result.status === "queued";
    const directCounts = resultCounts(result);
    const deliveringEligible =
      isDelivering && !directCounts ? countValue(result.eligible_count) : null;
    const counts =
      directCounts ??
      (deliveringEligible !== null
        ? { eligibleCount: deliveringEligible, sentCount: 0, blockedCount: 0, failedCount: 0 }
        : null);
    if (!counts)
      return {
        ok: false as const,
        code: "INVALID_STORE_RESPONSE",
        retryable: true,
        error:
          "The Store accepted the request but did not return broadcast totals. Retry this same request from history.",
      };

    const completed = await context.supabase.rpc("complete_crm_announcement", {
      _request_id: data.request_id,
      _eligible_count: counts.eligibleCount,
      _sent_count: counts.sentCount,
      _blocked_count: counts.blockedCount,
      _failed_count: counts.failedCount,
    });
    const completedBody = objectValue(completed.data);
    if (completed.error || completedBody?.["ok"] !== true)
      return {
        ok: false as const,
        code: "HISTORY_SAVE_FAILED",
        retryable: true,
        error:
          "The Store confirmed the broadcast, but its totals could not be saved. Retry this same request from history.",
      };
    return {
      ok: true as const,
      ...counts,
      ...(deliveringEligible !== null ? { delivering: true as const } : {}),
      ...(result.quiet_hours ? { quietHours: true as const } : {}),
    };
  });
