import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileImage, LoaderCircle, Copy, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getFoxgenPaymentProof } from "@/lib/foxgen.functions";
import { marketplaceData } from "@/lib/foxgen-marketplace";
import { text, type FoxgenOrder } from "@/lib/foxgen-orders";
import { foxgenDate } from "./FoxgenCustomersShared";

export function FoxgenPaymentEvidence({
  order,
  kind = "order",
  compact = false,
}: {
  order: FoxgenOrder;
  kind?: "order" | "topup";
  compact?: boolean;
}) {
  const load = useServerFn(getFoxgenPaymentProof);
  const [zoom, setZoom] = useState(100);
  const [open, setOpen] = useState(false);
  const [requested, setRequested] = useState(false);
  const d = useMemo(() => marketplaceData(order.data), [order.data]);
  const reference = d["payment_reference"] ?? d["transaction_id"] ?? d["reference"];
  const autoLoad =
    !compact &&
    (d["has_payment_proof"] === true ||
      ["under_review", "payment_submitted"].includes(order.status));
  const query = useQuery({
    queryKey: ["foxgen-proof", kind, order.external_id],
    enabled: autoLoad || requested,
    staleTime: 10 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: 1,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), 20000),
      );
      const result = await Promise.race([load({ data: { id: order.external_id, kind } }), timeout]);
      if (!result.ok) throw new Error(result.error);
      return { base64: result.base64, mime: result.mime };
    },
  });
  const proof = useMemo(() => {
    if (!query.data) return null;
    const bytes = Uint8Array.from(atob(query.data.base64), (c) => c.charCodeAt(0));
    return {
      url: URL.createObjectURL(new Blob([bytes], { type: query.data.mime })),
      mime: query.data.mime,
    };
  }, [query.data]);
  useEffect(
    () => () => {
      if (proof) URL.revokeObjectURL(proof.url);
    },
    [proof],
  );
  const busy = query.isFetching;
  const error = query.isError
    ? query.error.message === "timeout"
      ? "Store did not answer in time."
      : query.error.message || "Could not load the screenshot."
    : null;
  const viewProof = useCallback(() => {
    setZoom(100);
    if (!requested && !autoLoad) setRequested(true);
    else void query.refetch();
  }, [requested, autoLoad, query]);
  async function copyReference() {
    if (typeof reference !== "string" || !reference) return;
    try {
      await navigator.clipboard.writeText(reference);
      toast.success("Transaction ID copied");
    } catch {
      toast.error("Could not copy transaction ID");
    }
  }
  const viewer = (
    <>
      {proof?.mime !== "application/pdf" && (
        <div className="mb-3 flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            title="Zoom out"
            aria-label="Zoom out"
            disabled={zoom <= 100}
            onClick={() => setZoom((value) => value - 25)}
          >
            <Minus />
          </Button>
          <span className="figure min-w-12 text-center text-sm">{zoom}%</span>
          <Button
            variant="outline"
            size="icon"
            title="Zoom in"
            aria-label="Zoom in"
            disabled={zoom >= 300}
            onClick={() => setZoom((value) => value + 25)}
          >
            <Plus />
          </Button>
        </div>
      )}
      {proof &&
        (proof.mime === "application/pdf" ? (
          <object data={proof.url} type="application/pdf" className="h-[75dvh] w-full">
            <a href={proof.url} target="_blank" rel="noreferrer">
              Open payment slip
            </a>
          </object>
        ) : (
          <div className="flex max-h-[75dvh] justify-center overflow-auto rounded-md border bg-muted">
            <img
              src={proof.url}
              alt="Customer-submitted payment screenshot"
              className={
                zoom === 100 ? "max-h-[75dvh] w-auto max-w-full object-contain" : "max-w-none"
              }
              style={zoom === 100 ? undefined : { width: `${zoom}%` }}
            />
          </div>
        ))}
    </>
  );
  const action = (
    <Button
      variant="outline"
      size={compact ? "sm" : "default"}
      disabled={busy}
      onClick={() => {
        setOpen(true);
        if (!proof) viewProof();
      }}
    >
      {busy ? <LoaderCircle className="animate-spin" /> : <FileImage />}
      {busy ? "Loading proof…" : compact ? "View screenshot" : "View payment screenshot"}
    </Button>
  );
  const dialog = (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) setZoom(100);
      }}
    >
      <DialogContent
        overlayClassName="bg-black/60 backdrop-blur-md"
        className="max-h-[95dvh] w-[96vw] max-w-5xl overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="break-all">
            {kind === "topup" ? "Wallet top-up evidence" : "Payment evidence"} ·{" "}
            {String(d["order_number"] ?? order.external_id)}
          </DialogTitle>
          <DialogDescription>
            {proof?.mime ?? "Private payment document"} · Owner-only viewer
          </DialogDescription>
        </DialogHeader>
        {busy && <p role="status">Loading payment screenshot…</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {proof && viewer}
      </DialogContent>
    </Dialog>
  );
  if (compact)
    return (
      <>
        {action}
        {dialog}
      </>
    );
  return (
    <section className="mb-5 min-w-0 rounded-lg border bg-card p-4 shadow-card sm:p-5">
      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <h2 className="min-w-0 text-lg font-semibold">Payment evidence</h2>
        {action}
      </div>
      <dl className="my-4 grid min-w-0 gap-4 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Transaction ID / UTR</dt>
          <dd className="mt-1 flex min-w-0 items-start gap-2">
            <span className="figure min-w-0 break-all text-sm">
              {reference ? text(reference) : "No transaction reference received"}
            </span>
            {typeof reference === "string" && reference && (
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0"
                aria-label="Copy transaction ID"
                title="Copy transaction ID"
                onClick={copyReference}
              >
                <Copy />
              </Button>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Payment method</dt>
          <dd className="mt-1 break-words text-sm">
            {text(d["payment_method_name"] ?? d["payment_method"])}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Proof submitted</dt>
          <dd className="mt-1 text-sm">
            {foxgenDate(d["proof_submitted_at"] ?? d["payment_submitted_at"])}
          </dd>
        </div>
      </dl>
      {busy && (
        <p role="status" className="py-8 text-center text-sm text-muted-foreground">
          Loading payment screenshot…
        </p>
      )}
      {proof && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group relative block h-40 w-32 overflow-hidden rounded-md border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Open payment screenshot full screen"
          title="Open full screen"
        >
          {proof.mime === "application/pdf" ? (
            <span className="flex h-full items-center justify-center text-xs text-muted-foreground">
              PDF slip
            </span>
          ) : (
            <img src={proof.url} alt="" className="h-full w-full object-cover object-top" />
          )}
          <span className="absolute inset-x-0 bottom-0 bg-black/60 py-1 text-center text-xs text-white opacity-90 group-hover:opacity-100">
            Tap to enlarge
          </span>
        </button>
      )}
      {error && !open && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {!proof && !busy && !error && (
        <p className="text-sm text-muted-foreground">No payment screenshot loaded.</p>
      )}
      {dialog}
    </section>
  );
}
