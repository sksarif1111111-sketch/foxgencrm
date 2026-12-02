import { useMemo, useState } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Check,
  LoaderCircle,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/crm/PageHeader";
import { DeliveryCountdown } from "@/components/crm/DeliveryCountdown";
import { FoxgenSource, FoxgenStatus } from "@/components/crm/FoxgenStatus";
import { FoxgenOrderSkeleton } from "@/components/crm/FoxgenOrderSkeleton";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { foxgenDetailOptions } from "@/lib/foxgen-queries";
import { operateFoxgenOrder } from "@/lib/foxgen.functions";
import {
  ActionSchema,
  allowedAction,
  deliveryEmails,
  isBot,
  orderData,
  text,
  slaMinutes,
  timestamp,
  type FoxgenAction,
  type FoxgenActionInput,
  type FoxgenOrder,
} from "@/lib/foxgen-orders";
import type { Json } from "@/integrations/supabase/types";
import { customerCountryLabel, customerExternalId, snapshotNumber } from "@/lib/foxgen-customers";
import { FoxgenOrderActivity } from "@/components/crm/FoxgenOrderActivity";
import { FoxgenPaymentEvidence } from "@/components/crm/FoxgenPaymentEvidence";
import {
  moneyLabel,
  paymentGroup,
  PAYMENT_GROUPS,
  visibleStoreFields,
} from "@/lib/foxgen-presentation";
import { Checkbox } from "@/components/ui/checkbox";
import { ApprovalCountdown } from "@/components/crm/ApprovalCountdown";
import { FoxgenDeliveryForm } from "@/components/crm/FoxgenDeliveryForm";
import { FoxgenCustomerActions } from "@/components/crm/FoxgenCustomerActions";
import { DeliveryEmail, EmailDeliveryButton } from "@/components/crm/DeliveryEmail";
import { needsReview } from "@/lib/foxgen-workspace";

export const Route = createFileRoute("/_authenticated/foxgen-orders/$id")({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(foxgenDetailOptions(params.id)),
  pendingMs: 150,
  pendingComponent: FoxgenOrderSkeleton,
  errorComponent: FoxgenDetailError,
  notFoundComponent: () => <p>Foxy AI Hub order not found.</p>,
  head: () => ({
    meta: [
      { title: "Foxy AI Hub Order Details — Foxy AI Hub" },
      {
        name: "description",
        content:
          "Review a Foxy AI Hub order, approve payment and send delivery material to the customer.",
      },
      { property: "og:title", content: "Foxy AI Hub Order Details — Foxy AI Hub" },
      {
        property: "og:description",
        content:
          "Review a Foxy AI Hub order, approve payment and send delivery material to the customer.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FoxgenDetail,
});
function FoxgenDetailError() {
  const router = useRouter();
  return (
    <div role="alert" className="space-y-4">
      <p className="text-destructive">Could not load this Store order. Try again in a moment.</p>
      <Button variant="outline" onClick={() => router.invalidate()}>
        Try again
      </Button>
    </div>
  );
}
const successMessages: Record<FoxgenAction["action"], string> = {
  approve: "Payment approved",
  approve_and_deliver: "Order approved and delivered",
  reject: "Store confirmed order rejection",
  add_fulfillment: "Delivery material saved",
  deliver_email: "Delivered to the customer by email",
  deliver_telegram: "Delivered to the customer via Telegram",
  request_info: "More information requested from the customer",
};
type Overlay = {
  version: string;
  status: string;
  data: Record<string, Json | undefined>;
  message: string;
};
function FoxgenDetail() {
  const { id } = Route.useParams();
  const q = useSuspenseQuery(foxgenDetailOptions(id));
  const qc = useQueryClient();
  const operate = useServerFn(operateFoxgenOrder);
  const [busy, setBusy] = useState<FoxgenAction["action"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<"reject" | "request_info" | "add_fulfillment" | null>(null);
  const [content, setContent] = useState("");
  const [kind, setKind] = useState<"link" | "code" | "instructions">("link");
  const [confirmReject, setConfirmReject] = useState<Extract<
    FoxgenAction,
    { action: "reject" }
  > | null>(null);
  const [retryAction, setRetryAction] = useState<FoxgenAction | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [verified, setVerified] = useState(false);
  const source = q.data;
  const pendingSync = source && overlay?.version === source.source_updated_at ? overlay : null;
  const d = useMemo(
    () => pendingSync?.data ?? orderData(source?.data ?? null),
    [pendingSync, source?.data],
  );
  const orderJson = useMemo(() => JSON.parse(JSON.stringify(d)) as NonNullable<Json>, [d]);
  if (!source)
    return (
      <div className="space-y-4">
        <p>Foxy AI Hub order not found.</p>
        <Button asChild variant="outline">
          <Link to="/foxgen-orders">All Foxy AI Hub orders</Link>
        </Button>
      </div>
    );
  const o: FoxgenOrder = {
    ...source,
    status: pendingSync?.status ?? source.status,
    data: orderJson,
  };
  function open(next: typeof form) {
    setError(null);
    setContent("");
    setForm(next);
  }
  async function run(input: FoxgenActionInput | FoxgenAction) {
    if (!source || busy || (input.action === "approve" && !verified)) return;
    const parsed = ActionSchema.safeParse({
      ...input,
      request_id: "request_id" in input ? input.request_id : crypto.randomUUID(),
    });
    if (!parsed.success) {
      setError("Enter the required details before sending.");
      return;
    }
    const action = parsed.data;
    setBusy(action.action);
    setError(null);
    setRetryAction(null);
    try {
      const r = await operate({ data: action });
      if (!r.ok) {
        setRetryAction(action);
        setError(r.error);
        toast.error(r.error);
        return;
      }
      const next = { ...d };
      let status = o.status;
      if (action.action === "approve") {
        status = "payment_confirmed";
        next["confirmed_at"] ??= new Date().toISOString();
      }
      if (action.action === "reject") status = "rejected";
      if (action.action === "add_fulfillment") next["has_fulfillment"] = true;
      if (action.action === "deliver_email" || action.action === "deliver_telegram") {
        status = "delivered";
        next["delivered_at"] = new Date().toISOString();
      }
      const message = successMessages[action.action];
      setOverlay({ version: source.source_updated_at, status, data: next, message });
      toast.success(message);
      setForm(null);
      setConfirmReject(null);
      setContent("");
      await qc.invalidateQueries({ queryKey: ["foxgen"] });
    } catch {
      setRetryAction(action);
      const message =
        "Could not reach the store. Check the order's latest status before trying again.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }
  const can = (action: FoxgenAction["action"]) => !pendingSync && allowedAction(action, o);
  const icon = (action: FoxgenAction["action"], normal: React.ReactNode) =>
    busy === action ? <LoaderCircle className="animate-spin" /> : normal;
  const showDelivery = [
    "payment_confirmed",
    "awaiting_fulfillment",
    "awaiting_email",
    "delayed",
  ].includes(o.status);
  const customerId = customerExternalId(o.data);
  const confirmed = timestamp(d["confirmed_at"]);
  const deadline =
    confirmed === null
      ? null
      : new Date(confirmed + slaMinutes(d["shop_delivery_sla_minutes"]) * 60000).toLocaleString();
  const payment = paymentGroup(o);
  const rejectDestination = isBot(d)
    ? d["telegram_username"]
      ? `Telegram chat (@${String(d["telegram_username"]).replace(/^@/, "")})`
      : d["telegram_user_id"]
        ? `Telegram chat (ID ${String(d["telegram_user_id"])})`
        : "Telegram chat"
    : typeof d["customer_email"] === "string" && d["customer_email"].trim()
      ? `Email (${d["customer_email"].trim()}) + Store account`
      : "Email + Store account";
  const date = (value: unknown) => {
    const at = timestamp(value);
    return at === null ? null : new Date(at).toLocaleString();
  };
  return (
    <div className="foxgen-section min-w-0">
      <Link
        to="/foxgen-orders"
        className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Foxy AI Hub Store Orders
      </Link>
      <PageHeader
        title={String(d["order_number"] ?? (o.name || o.external_id))}
        description={o.name || undefined}
        actions={
          <Button variant="outline" disabled={q.isFetching || !!busy} onClick={() => q.refetch()}>
            <RefreshCw className={q.isFetching ? "animate-spin" : ""} />
            {q.isFetching ? "Refreshing…" : "Refresh"}
          </Button>
        }
      />
      <section className="mb-5 rounded-lg border bg-card p-4 shadow-card sm:p-5">
        <div className="mb-4">
          <DeliveryEmail emails={deliveryEmails(d)} data={d} />
        </div>
        <h2 className="mb-4 text-lg font-extrabold">Order overview</h2>
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <Field label="Order ID" value={d["order_number"] ?? o.external_id} />
          <Field label="External Store ID" value={o.external_id} />
          <Field label="Total amount" value={moneyLabel(o.amount, o.currency)} />
          <Field
            label="Subtotal"
            value={
              snapshotNumber(o.data, "subtotal") !== null
                ? moneyLabel(snapshotNumber(o.data, "subtotal"), o.currency)
                : null
            }
          />
          <Field
            label="Coupon code"
            value={
              typeof d["coupon_code"] === "string" && d["coupon_code"].trim()
                ? d["coupon_code"].trim()
                : null
            }
          />
          <Field
            label="Discount"
            value={
              (snapshotNumber(o.data, "discount") ?? snapshotNumber(o.data, "discount_amount")) !==
              null
                ? moneyLabel(
                    snapshotNumber(o.data, "discount") ?? snapshotNumber(o.data, "discount_amount"),
                    o.currency,
                  )
                : null
            }
          />
          <Field label="Currency" value={o.currency} />
          <Field label="Country" value={customerCountryLabel(o.data)} />
          <Field label="Created" value={date(d["created_at"] ?? d["order_created_at"])} />
          <Field label="Last updated" value={date(o.source_updated_at)} />
        </dl>
      </section>
      <div className="mb-6 flex flex-wrap gap-2">
        <FoxgenStatus status={o.status} />
        <FoxgenSource data={d} />
        <ApprovalCountdown order={o} />
        <DeliveryCountdown
          status={o.status}
          confirmedAt={d["confirmed_at"]}
          slaMinutes={d["shop_delivery_sla_minutes"]}
          deliveredAt={d["delivered_at"]}
        />
      </div>
      {pendingSync && (
        <p role="status" className="mb-4 rounded-lg border bg-accent p-3 text-sm">
          {pendingSync.message}. Waiting for the Store's next sync before another action.
        </p>
      )}
      {error && !form && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center gap-3 text-sm text-destructive"
        >
          <p>{error}</p>
          {retryAction && !busy && (
            <Button variant="outline" size="sm" onClick={() => run(retryAction)}>
              Retry same request
            </Button>
          )}
        </div>
      )}
      {q.isRefetchError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Could not refresh this order. Showing the last received information.
        </p>
      )}
      <FoxgenPaymentEvidence key={`evidence:${o.external_id}`} order={o} />
      {needsReview(o) && (
        <div className="mb-6 flex items-start gap-3 border-l-2 border-warning py-2 pl-4">
          <Checkbox
            id="payment-verified"
            checked={verified}
            onCheckedChange={(v) => setVerified(v === true)}
          />
          <Label htmlFor="payment-verified" className="text-sm leading-5">
            I checked the transaction and confirmed the payment was actually received. A screenshot
            alone is not verification.
          </Label>
        </div>
      )}
      <div className="mb-4 flex justify-end">
        {allowedAction("reject", o) && (
          <>
            <Button
              variant="outline"
              disabled={!!busy || !can("reject")}
              onClick={() => open("reject")}
            >
              <X />
              Reject
            </Button>
          </>
        )}
      </div>
      <FoxgenDeliveryForm
        key={`delivery:${id}`}
        order={o}
        verified={verified || !needsReview(o)}
        onDelivered={() => {
          setOverlay({
            version: source.source_updated_at,
            status: "delivered",
            data: { ...d },
            message: "Store confirmed approval and delivery",
          });
        }}
      />
      <div className="mb-6 flex flex-wrap gap-3">
        {showDelivery && (
          <Button
            variant="outline"
            disabled={!!busy || !can("add_fulfillment")}
            onClick={() => open("add_fulfillment")}
          >
            <Plus />
            Add delivery material
          </Button>
        )}
        {showDelivery && (
          <EmailDeliveryButton
            order={o}
            disabled={!!busy || !can("deliver_email")}
            busy={busy === "deliver_email"}
            onSend={run}
          />
        )}
        {showDelivery && (isBot(d) || !!d["telegram_user_id"]) && (
          <Button
            variant="secondary"
            disabled={!!busy || !can("deliver_telegram")}
            onClick={() => run({ action: "deliver_telegram", order_id: id })}
          >
            {icon("deliver_telegram", <Send />)}
            {busy === "deliver_telegram" ? "Sending via Telegram…" : "Send via Telegram"}
          </Button>
        )}
        {allowedAction("request_info", o) && (
          <Button
            variant="outline"
            disabled={!!busy || !!pendingSync}
            onClick={() => open("request_info")}
          >
            <MessageCircle />
            Request more info
          </Button>
        )}
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-3">
        <section className="min-w-0 rounded-lg border bg-card p-4 shadow-card">
          <h2 className="mb-4 text-lg font-semibold">Customer</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Customer name</dt>
              <dd className="mt-1 break-words text-sm">
                {customerId ? (
                  <Link
                    to="/foxgen-customers/$id"
                    params={{ id: customerId }}
                    className="font-medium text-primary hover:underline"
                  >
                    {text(d["customer_name"] ?? d["name"] ?? customerId)}
                  </Link>
                ) : (
                  text(d["customer_name"] ?? d["name"])
                )}
              </dd>
            </div>
            {customerId && (
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Customer ID</dt>
                <dd className="mt-1 break-all text-sm">
                  <Link
                    to="/foxgen-customers/$id"
                    params={{ id: customerId }}
                    className="font-semibold text-primary hover:underline"
                  >
                    {text(d["member_number"] ?? customerId)}
                  </Link>
                </dd>
              </div>
            )}
            {Object.entries({
              "Customer email": d["customer_email"],
              "Delivery emails": d["delivery_emails"],
              "Telegram username": d["telegram_username"],
              "Telegram ID": d["telegram_user_id"],
            }).map(([label, value]) => (
              <Field key={label} label={label} value={value} />
            ))}
          </dl>
        </section>
        <section className="min-w-0 rounded-lg border bg-card p-4 shadow-card">
          <h2 className="mb-4 text-lg font-extrabold">Payment information</h2>
          <dl className="grid grid-cols-2 gap-4">
            <Field label="Amount" value={d["payment_amount"] ?? moneyLabel(o.amount, o.currency)} />
            <Field label="Payment method" value={d["payment_method_name"] ?? d["payment_method"]} />
            <Field
              label="Payment status"
              value={payment ? PAYMENT_GROUPS[payment].label : d["payment_status"]}
            />
            <Field label="Transaction reference" value={d["payment_reference"]} />
            <Field
              label="Submitted"
              value={date(d["proof_submitted_at"] ?? d["payment_submitted_at"])}
            />
            <Field label="Verified" value={date(d["confirmed_at"])} />
          </dl>
        </section>
        <section className="min-w-0 rounded-lg border bg-card p-4 shadow-card">
          <h2 className="mb-4 text-lg font-extrabold">Delivery management</h2>
          <dl className="grid grid-cols-2 gap-4">
            <Field
              label="Delivery status"
              value={d["delivery_status"] ?? o.status.replaceAll("_", " ")}
            />
            <Field
              label="Delivery material"
              value={d["has_fulfillment"] === true ? "Available" : "Not added"}
            />
            <Field label="Confirmation time" value={date(d["confirmed_at"])} />
            <Field label="Delivery deadline" value={deadline} />
            <Field label="Completed" value={date(d["delivered_at"])} />
          </dl>
          <div className="mt-3">
            <DeliveryCountdown
              status={o.status}
              confirmedAt={d["confirmed_at"]}
              slaMinutes={d["shop_delivery_sla_minutes"]}
              deliveredAt={d["delivered_at"]}
            />
          </div>
        </section>
      </div>
      {(() => {
        const list = Array.isArray(d["line_items"])
          ? d["line_items"]
          : Array.isArray(d["items"])
            ? d["items"]
            : [];
        const first = list[0];
        const item: Record<string, unknown> =
          typeof first === "object" && first !== null && !Array.isArray(first)
            ? (first as Record<string, unknown>)
            : {};
        const name =
          item["name"] ??
          item["product_name"] ??
          (typeof first === "string" ? first : null) ??
          d["product_name"] ??
          (o.name || "—");
        const qty = item["quantity"] ?? d["quantity"] ?? 1;
        return (
          <section className="mt-5 rounded-lg border bg-card p-4 shadow-card">
            <h2 className="mb-2 text-lg font-semibold">Product</h2>
            <p className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 font-bold">
              <span className="min-w-0 break-words">{text(name)}</span>
              <span className="figure">×{text(qty)}</span>
            </p>
            {list.length > 1 && (
              <p className="mt-1 text-xs text-muted-foreground">+{list.length - 1} more item(s)</p>
            )}
          </section>
        );
      })()}
      {customerId && (
        <FoxgenCustomerActions
          key={`customer-actions:${customerId}`}
          customerId={customerId}
          orderId={id}
          data={o.data}
        />
      )}
      <FoxgenOrderActivity id={id} order={source} />
      <details className="mt-5 border-t pt-4">
        <summary className="cursor-pointer text-sm font-medium">Imported order fields</summary>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          {Object.entries(visibleStoreFields(o.data)).map(([label, value]) => (
            <Field key={label} label={label.replaceAll("_", " ")} value={value} />
          ))}
        </dl>
      </details>
      <Dialog
        open={!!form && !confirmReject}
        onOpenChange={(value) => {
          if (!value && !busy) {
            setForm(null);
            setError(null);
          }
        }}
      >
        <DialogContent className="foxgen-section">
          <DialogHeader>
            <DialogTitle>
              {form === "reject"
                ? "Reject order"
                : form === "add_fulfillment"
                  ? "Add delivery material"
                  : "Request more info"}
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const input =
                form === "reject"
                  ? { action: form, order_id: id, reason: content }
                  : form === "request_info"
                    ? { action: form, order_id: id, message: content }
                    : { action: "add_fulfillment", order_id: id, kind, content };
              const retryId =
                retryAction &&
                JSON.stringify({ ...retryAction, request_id: null }) ===
                  JSON.stringify({ ...input, request_id: null })
                  ? retryAction.request_id
                  : crypto.randomUUID();
              const parsed = ActionSchema.safeParse({ ...input, request_id: retryId });
              if (!parsed.success) {
                setError("Enter the required details before sending.");
                return;
              }
              if (parsed.data.action === "reject") {
                setError(null);
                setConfirmReject(parsed.data);
                return;
              }
              run(parsed.data);
            }}
          >
            {form === "add_fulfillment" && (
              <div>
                <Label className="mb-2 block">Kind</Label>
                <Select
                  value={kind}
                  onValueChange={(v) => {
                    if (v === "link" || v === "code" || v === "instructions") setKind(v);
                  }}
                >
                  <SelectTrigger aria-label="Delivery material kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="link">Link</SelectItem>
                    <SelectItem value="code">Code</SelectItem>
                    <SelectItem value="instructions">Instructions</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>
              <Label htmlFor="fg-content" className="mb-2 block">
                {form === "reject" ? "Reason" : form === "request_info" ? "Message" : "Content"}
              </Label>
              <Textarea
                id="fg-content"
                required
                disabled={!!busy}
                maxLength={form === "reject" ? 500 : form === "request_info" ? 2000 : 10000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={5}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={!!busy || !content.trim()}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
              {busy
                ? "Sending to store…"
                : form === "reject"
                  ? "Review rejection"
                  : form === "add_fulfillment"
                    ? "Save delivery material"
                    : "Send request"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!confirmReject}
        onOpenChange={(value) => {
          if (!value && !busy) {
            setConfirmReject(null);
            setError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm order rejection</DialogTitle>
            <DialogDescription>
              This will reject payment for this order, mark it as rejected, and notify the customer
              with the reason below.
            </DialogDescription>
          </DialogHeader>
          <dl className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Order</dt>
              <dd className="font-semibold text-right break-all">
                {String(d["order_number"] ?? o.external_id)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Where it goes</dt>
              <dd className="font-semibold text-right break-words">{rejectDestination}</dd>
            </div>
          </dl>
          <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border p-3 text-sm">
            {confirmReject?.reason}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={!!busy}
              onClick={() => {
                setConfirmReject(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!!busy || !confirmReject}
              onClick={() => {
                if (confirmReject) run(confirmReject);
              }}
            >
              {busy === "reject" ? <LoaderCircle className="animate-spin" /> : <X />}
              {busy === "reject" ? "Rejecting…" : "Confirm & Reject"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
function Field({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-all text-sm">{text(value)}</dd>
    </div>
  );
}
