import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Copy, RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { foxgenConnectionOptions } from "@/lib/foxgen-queries";
import { testFoxgenConnection } from "@/lib/foxgen.functions";

const buildSetup = (
  storeUrl: string,
  syncUrl: string,
) => `Connect Foxy AI Hub Store to the existing Foxy AI Hub, preserving the Store's own checkout, wallet ledger, inventory and Telegram bot.
CRM sync URL: ${syncUrl}
Use the owner's existing inbound sync key as server-only FOXGEN_CRM_API_KEY. Never send the login password. Do not rotate the key automatically.
POST JSON { records: [...] } with Authorization: Bearer <sync key>; maximum 100 records and 256 KB per batch.
Each record: entity, external_id (stable source ID), name, status, amount, currency, updated_at (actual ISO source version), data (object).
Supported entities: orders, payments, customers, products, refunds, expenses, inventory.
Use a durable outbox after source transactions commit. Backfill existing records. Retry network errors/503 with the SAME IDs and timestamps; surface failures to the owner. Send cancellation/deletion tombstones rather than deleting history.
Send all website accounts and Telegram members as customers, with member_number, joined_at, telegram_username, telegram_user_id and snapshot wallet_balance/wallet_currency. Every order and payment must include data.customer_external_id matching the customer external_id exactly.
Orders: send channel (bot/website), order_number, customer_name, payment_method_name, payment_status, payment_reference, items, confirmed_at ONLY after verified payment, delivered_at ONLY after real delivery, shop_delivery_sla_minutes (30 unless configured), has_fulfillment and authorized delivery destinations. Send every payment/review/processing/delayed/delivered/cancelled/refunded transition with a newer source timestamp.
Payments/refunds related to an order must include data.order_external_id matching the order external_id exactly. Wallet deposits must stay distinct and must not be presented as order payments. Never send raw account credentials, secret keys, screenshots or publicly accessible private-proof URLs. Proofs stay in private Store storage. Include has_payment_proof and proof_submitted_at in order snapshots; do not send Telegram file URLs or bot tokens.
Enable CRM private proof access at GET /api/public/shop/v1/payment-proof/$id. Verify Authorization: Bearer SHOP_CRM_ACTION_KEY inside the handler before privileged reads. Validate the order UUID, look up that order's own payment_evidence_url, fetch telegram-file evidence server-side with the Store's existing bot (never re-register its webhook), and return only image/jpeg, image/png, image/webp or application/pdf bytes, maximum 5 MB, with Cache-Control: private, no-store and X-Content-Type-Options: nosniff. Do not accept arbitrary download URLs or return the bot token/file URL. For private storage use its authorized download API. Return 404 for absent proof and 401 for invalid authorization. The CRM already has an owner-only viewer calling this exact endpoint server-to-server.
The CRM uses server-only SHOP_CRM_ACTION_KEY to call ${storeUrl}/api/public/shop/v1/actions. Keep the existing approve, reject, request_info, add_fulfillment, deliver_email, deliver_telegram and upsert_product contracts. Verify authorization, current order state and duplicate actions inside the Store before financial or delivery effects; acknowledgement must follow durable commit and trigger a new CRM sync.
Catalogue upsert_product pushes remain unpublished until Store owner review. Never route imported orders through CRM supplier fulfillment.
Verify one real Store order appears under CRM Foxy AI Hub Store Orders, links to the right member, changes after payment review and reads back the real delivery timestamp. Do not claim live delivery verified without an authorized real test.`;

export function FoxgenConnectionSetup() {
  const query = useQuery(foxgenConnectionOptions);
  const testConnection = useServerFn(testFoxgenConnection);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    reachable: boolean;
    status: number | null;
    message?: string;
    error?: string;
  } | null>(null);
  const data = query.data;
  async function runTest() {
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testConnection());
    } catch {
      setTestResult({
        ok: false,
        reachable: false,
        status: null,
        error: "Could not run the connection test. Try again.",
      });
    } finally {
      setTesting(false);
    }
  }
  async function copy() {
    if (!data?.storeUrl || !data?.crmSyncUrl) return;
    try {
      await navigator.clipboard.writeText(buildSetup(data.storeUrl, data.crmSyncUrl));
      toast.success("Store connection instructions copied");
    } catch {
      toast.error("Could not copy. Try again from your browser.");
    }
  }
  return (
    <section className="mb-5 space-y-4 rounded-lg border bg-card p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Integration diagnostics</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className={query.isFetching ? "animate-spin" : ""} />
            Refresh diagnostics
          </Button>
          <Button variant="outline" size="sm" onClick={runTest} disabled={testing}>
            <RefreshCw className={testing ? "animate-spin" : ""} />
            {testing ? "Testing…" : "Test connection"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={copy}
            disabled={!data?.storeUrl || !data?.crmSyncUrl}
          >
            <Copy />
            Copy Store setup
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/settings">
              <Settings2 />
              Sync key
            </Link>
          </Button>
        </div>
      </div>
      {testResult && (
        <p
          role={testResult.ok ? "status" : "alert"}
          className={`text-sm ${testResult.ok ? "text-success" : "text-destructive"}`}
        >
          {testResult.message ?? testResult.error}
          {testResult.status !== null ? ` HTTP ${testResult.status}.` : ""}
        </p>
      )}
      {query.isPending ? (
        <div aria-label="Checking connection" className="h-24 animate-pulse rounded-md bg-muted" />
      ) : query.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Could not check the connection. Try again.
        </p>
      ) : (
        data && (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge variant={data.integration?.enabled ? "success" : "warning"}>
                {data.integration?.enabled ? "Inbound sync enabled" : "Inbound sync not enabled"}
              </Badge>
              <Badge
                variant={
                  data.actionsConfigured && testResult?.status !== 401 ? "success" : "warning"
                }
              >
                {!data.actionsConfigured
                  ? "Store action key missing"
                  : testResult?.status === 401
                    ? "Store action key rejected"
                    : testResult?.ok
                      ? "Store action key live-verified"
                      : "Store action key saved · not live-verified"}
              </Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {[
                ["Members", data.counts["customers"] ?? 0],
                ["Orders", data.counts["orders"] ?? 0],
                ["Payments", data.counts["payments"] ?? 0],
                ["Refunds", data.counts["refunds"] ?? 0],
                ["Products", data.counts["products"] ?? 0],
                ["Expenses", data.counts["expenses"] ?? 0],
                ["Inventory", data.counts["inventory"] ?? 0],
              ].map(([label, count]) => (
                <div key={label} className="rounded-md border bg-muted/50 p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="figure mt-1 text-xl font-semibold">{count}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-1 text-sm text-muted-foreground">
              <p className="break-all">
                Store URL in use:{" "}
                <span className="font-semibold text-foreground">{data.storeUrl}</span>
              </p>
              <p>
                Last import:{" "}
                {data.integration?.last_received_at
                  ? new Date(data.integration.last_received_at).toLocaleString()
                  : data.latest
                    ? new Date(data.latest).toLocaleString()
                    : "No records received"}
              </p>
            </div>
            <dl className="grid gap-2 border-t pt-3 text-sm sm:grid-cols-3">
              {[
                ["Missing member links", data.missingCustomer],
                ["Missing payment references", data.missingPaymentReference],
                ["Missing verified payment times", data.missingPaymentTime],
              ].map(([label, count]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="figure mt-1 font-bold">{count}</dd>
                </div>
              ))}
            </dl>
          </>
        )
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">Connection checklist</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            Create or copy the one-time inbound sync key in Settings; save it in the Store’s CRM
            settings with the CRM sync URL.
          </li>
          <li>
            Save the Store’s separate action key as SHOP_CRM_ACTION_KEY in this project’s secrets.
            This is not the inbound sync key.
          </li>
          <li>
            Copy Store setup and paste it into the Foxy AI Hub Store project’s Lovable chat to align
            its sender.
          </li>
          <li>
            Publish the CRM changes, then check a real order here and open its member profile.
          </li>
          <li>
            Enable private proof sharing in the Store using the copied setup; then submit a real
            Telegram screenshot and verify it on the matching CRM order before approving.
          </li>
        </ol>
      </details>
    </section>
  );
}
