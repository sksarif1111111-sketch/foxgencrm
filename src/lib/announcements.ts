import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export const ANNOUNCEMENT_MAX_LENGTH = 1000;
export const ANNOUNCEMENT_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const AnnouncementInputSchema = z
  .object({
    message: z.string().trim().min(1).max(ANNOUNCEMENT_MAX_LENGTH),
    request_id: z.string().uuid(),
  })
  .strict();

export const AnnouncementActionSchema = AnnouncementInputSchema.extend({
  action: z.literal("broadcast_announcement"),
  dry_run: z.boolean().optional(),
}).strict();

export type AnnouncementAction = z.infer<typeof AnnouncementActionSchema>;
export type Announcement = Database["public"]["Tables"]["crm_announcements"]["Row"];

export type AnnouncementCounts = {
  eligibleCount: number;
  sentCount: number;
  blockedCount: number;
  failedCount: number;
};

export function nextAnnouncementAt(
  lastSentAt: string | null | undefined,
  now = Date.now(),
): string | null {
  if (!lastSentAt) return null;
  const sent = Date.parse(lastSentAt);
  if (!Number.isFinite(sent)) return null;
  const next = sent + ANNOUNCEMENT_INTERVAL_MS;
  return next > now ? new Date(next).toISOString() : null;
}

export function announcementCountdown(target: string, now = Date.now()): string {
  const remainingMinutes = Math.max(0, Math.ceil((Date.parse(target) - now) / (60 * 1000)));
  return `${Math.floor(remainingMinutes / 60)}h ${remainingMinutes % 60}m`;
}

export function announcementPreview(message: string): string {
  const characters = Array.from(message.trim());
  return `${characters.slice(0, 50).join("")}${characters.length > 50 ? "…" : ""}`;
}
