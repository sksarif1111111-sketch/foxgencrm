import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/store/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const {
            handleStoreSync,
            hasSubmittedPaymentProof,
            isNewerStoreVersion,
            paymentProofPushMessage,
          } = await import("@/lib/store-sync");
          return await handleStoreSync(request, {
            authorize: async (hash) => {
              // Credential lookup only. Do not read/write store records before authorization.
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data, error } = await supabaseAdmin
                .from("store_integrations")
                .select("id")
                .eq("key_hash", hash)
                .eq("enabled", true)
                .maybeSingle();
              if (error) throw new Error(error.message);
              return data?.id ?? null;
            },
            ingest: async (id, batch) => {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { canonicalStatus } = await import("@/lib/foxgen-marketplace");
              const waitingStatuses = new Set(["under_review", "payment_submitted"]);
              const incomingApproval = batch.records.filter(
                (record) =>
                  record.entity === "orders" &&
                  waitingStatuses.has(canonicalStatus(record.status)) &&
                  hasSubmittedPaymentProof(record),
              );
              const existingById = new Map<
                string,
                { status: string; data: unknown; source_updated_at: string }
              >();
              if (incomingApproval.length) {
                const { data: existing } = await supabaseAdmin
                  .from("store_records")
                  .select("external_id,status,data,source_updated_at")
                  .eq("integration_id", id)
                  .eq("entity", "orders")
                  .in(
                    "external_id",
                    incomingApproval.map((r) => r.external_id),
                  );
                for (const row of existing ?? []) existingById.set(row.external_id, row);
              }
              const { data, error } = await supabaseAdmin.rpc("ingest_store_records", {
                _integration_id: id,
                _records: JSON.parse(JSON.stringify(batch.records)),
              });
              if (error) throw new Error(error.message);
              const newlyWaiting = incomingApproval.filter((record) => {
                const existing = existingById.get(record.external_id);
                if (existing && !isNewerStoreVersion(record.updated_at, existing.source_updated_at))
                  return false;
                return !(
                  existing &&
                  waitingStatuses.has(canonicalStatus(existing.status)) &&
                  hasSubmittedPaymentProof({
                    data:
                      existing.data &&
                      typeof existing.data === "object" &&
                      !Array.isArray(existing.data)
                        ? (existing.data as Record<string, unknown>)
                        : {},
                  })
                );
              });
              if (newlyWaiting.length) {
                try {
                  const { broadcastWebPush } = await import("@/lib/web-push.server");
                  const first = newlyWaiting[0];
                  await broadcastWebPush(supabaseAdmin, {
                    ...paymentProofPushMessage(newlyWaiting.length),
                    url:
                      newlyWaiting.length === 1 && first
                        ? `/foxgen-orders/${encodeURIComponent(first.external_id)}`
                        : "/dashboard",
                    tag: `foxgen-approval-${first?.external_id ?? "batch"}`,
                  });
                } catch {
                  // Push delivery is best-effort and must never fail Store sync.
                }
              }
              return data;
            },
          });
        } catch (error) {
          console.error(
            "Store sync failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return Response.json(
            { error: "Store sync unavailable; retry the same batch" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
