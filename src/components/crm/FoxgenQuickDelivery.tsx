import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { foxgenDetailOptions } from "@/lib/foxgen-queries";
import { marketplaceData } from "@/lib/foxgen-marketplace";
import { needsReview } from "@/lib/foxgen-workspace";
import { FoxgenPaymentEvidence } from "./FoxgenPaymentEvidence";
import { FoxgenDeliveryForm } from "./FoxgenDeliveryForm";
import { ApprovalCountdown } from "./ApprovalCountdown";
import { FoxgenRejectOrder } from "./FoxgenRejectOrder";

export function FoxgenQuickDelivery({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Sheet
      open={id !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="app-delivery-sheet max-h-[94dvh] overflow-y-auto rounded-t-lg px-4 pb-8 sm:mx-auto sm:max-w-2xl"
      >
        <SheetHeader className="mb-4 pr-6 text-left">
          <SheetTitle>Approve & Deliver</SheetTitle>
          <SheetDescription>Review payment and delivery destination</SheetDescription>
        </SheetHeader>
        {id && <QuickDeliveryBody key={id} id={id} />}
      </SheetContent>
    </Sheet>
  );
}

function QuickDeliveryBody({ id }: { id: string }) {
  const q = useQuery(foxgenDetailOptions(id));
  const [verified, setVerified] = useState(false);
  const [rejectedVersion, setRejectedVersion] = useState<string | null>(null);
  if (q.isPending)
    return (
      <p role="status" className="py-8 text-center text-muted-foreground">
        Loading order…
      </p>
    );
  if (q.isError)
    return (
      <div role="alert" className="space-y-3">
        <p className="text-destructive">Could not load this order.</p>
        <Button variant="outline" onClick={() => q.refetch()}>
          Try again
        </Button>
      </div>
    );
  const order = q.data;
  if (!order) return <p>This Store order is unavailable.</p>;
  const d = marketplaceData(order.data);
  const pendingRejection = rejectedVersion === order.source_updated_at;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link to="/foxgen-orders/$id" params={{ id }} className="break-all font-bold text-primary">
          {String(d["order_number"] ?? id)}
        </Link>
        <ApprovalCountdown order={order} />
      </div>
      <FoxgenPaymentEvidence order={order} />
      {needsReview(order) && (
        <div className="mb-4 flex items-start gap-3">
          <Checkbox
            id="quick-payment-verified"
            checked={verified}
            onCheckedChange={(value) => setVerified(value === true)}
          />
          <Label htmlFor="quick-payment-verified" className="text-sm leading-5">
            I checked the transaction and confirmed the payment was actually received. A screenshot
            alone is not verification.
          </Label>
        </div>
      )}
      {pendingRejection ? (
        <p role="status" className="py-4 text-sm text-muted-foreground">
          Store confirmed rejection. Waiting for sync.
        </p>
      ) : (
        <>
          <div className="mb-4 flex justify-end">
            <FoxgenRejectOrder
              order={order}
              onRejected={() => {
                setRejectedVersion(order.source_updated_at);
                setVerified(false);
              }}
            />
          </div>
          <FoxgenDeliveryForm
            order={order}
            verified={verified || !needsReview(order)}
            onDelivered={() => {
              setVerified(false);
            }}
          />
        </>
      )}
    </>
  );
}
