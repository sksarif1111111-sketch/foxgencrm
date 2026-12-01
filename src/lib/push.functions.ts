import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

const SubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(2000)
    .refine((url) => url.startsWith("https://"), {
      message: "Push endpoint must use HTTPS",
    }),
  p256dh: z.string().min(16).max(500),
  auth: z.string().min(8).max(500),
  userAgent: z.string().max(300).optional(),
});

async function assertOwner(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const role = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (role.error || !role.data) throw new Error("Forbidden");
}

export const getPushConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertOwner(context);
    const { loadVapidKeys } = await import("./web-push.server");
    const vapid = await loadVapidKeys();
    const { count, error } = await context.supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not check push notification status.");
    return {
      configured: Boolean(vapid),
      publicKey: vapid?.publicKey ?? null,
      deviceCount: count ?? 0,
    };
  });

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SubscriptionSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertOwner(context);
    const { error } = await context.supabase.from("push_subscriptions").upsert(
      {
        user_id: context.userId,
        endpoint: data.endpoint,
        p256dh: data.p256dh,
        auth: data.auth,
        user_agent: data.userAgent ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );
    if (error) throw new Error("Could not save push notification subscription.");
    return { ok: true as const };
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ endpoint: z.string().url().max(2000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertOwner(context);
    const { error } = await context.supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", data.endpoint)
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not disable push notifications.");
    return { ok: true as const };
  });

export const sendTestPushNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { broadcastWebPush } = await import("./web-push.server");
    const result = await broadcastWebPush(supabaseAdmin, {
      title: "Foxy AI Hub",
      body: "Push notifications are active for orders waiting for approval.",
      url: "/dashboard",
      tag: "foxgen-test-push",
    });
    return result;
  });
