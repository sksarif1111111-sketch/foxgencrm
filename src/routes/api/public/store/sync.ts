import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/store/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { handleStoreSync } = await import("@/lib/store-sync");
          return await handleStoreSync(request, {
            authorize: async (hash) => {
              // Credential lookup only. Do not read/write store records before authorization.
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data, error } = await supabaseAdmin.from("store_integrations").select("id").eq("key_hash", hash).eq("enabled", true).maybeSingle();
              if (error) throw new Error(error.message);
              return data?.id ?? null;
            },
            ingest: async (id, batch) => {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { canonicalStatus } = await import("@/lib/foxgen-marketplace");
              const waitingStatuses = new Set(["under_review", "payment_submitted"]);
              const incomingApproval = batch.records.filter(
                (record) => record.entity === "orders" && waitingStatuses.has(canonicalStatus(record.status)),
              );
              let alreadyWaiting = new Set<string>();
              if (incomingApproval.length) {
                const { data: existing } = await supabaseAdmin
                  .from("store_records")
                  .select("external_id,status")
                  .eq("integration_id", id)
                  .eq("entity", "orders")
                  .in("external_id", incomingApproval.map((r) => r.external_id));
                alreadyWaiting = new Set(
                  (existing ?? [])
                    .filter((row) => waitingStatuses.has(canonicalStatus(row.status)))
                    .map((row) => row.external_id),
                );
              }
              const { data, error } = await supabaseAdmin.rpc("ingest_store_records", { _integration_id: id, _records: JSON.parse(JSON.stringify(batch.records)) });
              if (error) throw new Error(error.message);
              const newlyWaiting = incomingApproval.filter((r) => !alreadyWaiting.has(r.external_id));
              if (newlyWaiting.length) {
                try {
                  const { broadcastWebPush } = await import("@/lib/web-push.server");
                  const first = newlyWaiting[0];
                  const firstOrderNumber =
                    typeof first?.data?.["order_number"] === "string" && first.data["order_number"].trim()
                      ? first.data["order_number"].trim()
                      : first?.name || first?.external_id || "New order";
                  await broadcastWebPush(supabaseAdmin, {
                    title:
                      newlyWaiting.length === 1
                        ? `Order waiting for approval: ${firstOrderNumber}`
                        : `${newlyWaiting.length} orders waiting for approval`,
                    body:
                      newlyWaiting.length === 1
                        ? `${first?.name || firstOrderNumber} needs payment review.`
                        : `Includes ${firstOrderNumber} and ${newlyWaiting.length - 1} more.`,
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
          console.error("Store sync failed", error instanceof Error ? error.message : "Unknown error");
          return Response.json({ error: "Store sync unavailable; retry the same batch" }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});