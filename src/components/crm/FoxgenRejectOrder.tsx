import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, X } from "lucide-react";
import { toast } from "sonner";
import { operateFoxgenOrder } from "@/lib/foxgen.functions";
import {
  ActionSchema,
  allowedAction,
  isBot,
  orderData,
  type FoxgenOrder,
} from "@/lib/foxgen-orders";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Rejection = Extract<import("@/lib/foxgen-orders").FoxgenAction, { action: "reject" }>;

export function FoxgenRejectOrder({
  order,
  onRejected,
  disabled = false,
}: {
  order: FoxgenOrder;
  onRejected: () => void;
  disabled?: boolean;
}) {
  const operate = useServerFn(operateFoxgenOrder);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<Rejection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const retry = useRef<Rejection | null>(null);
  const eligible = !disabled && allowedAction("reject", order);
  const data = orderData(order.data);
  if (!allowedAction("reject", order)) return null;
  async function send() {
    if (!action || lock.current || !eligible) return;
    if (!navigator.onLine) {
      setError("You are offline. Reconnect before rejecting this order.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    retry.current = action;
    try {
      const result = await operate({ data: action });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onRejected();
      setOpen(false);
      setReason("");
      setAction(null);
      retry.current = null;
      toast.success(
        isBot(data)
          ? "Order rejected — notice dispatched via Telegram chat"
          : "Order rejected — notice dispatched via email and store account",
      );
      await qc.invalidateQueries({ queryKey: ["foxgen"] });
    } catch {
      setError(
        "Could not confirm rejection. Retry uses the same request to avoid duplicate notifications.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="destructive"
        className="h-11"
        disabled={!eligible || busy}
        onClick={() => {
          setOpen(true);
          setError(null);
        }}
      >
        <X /> Reject
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) {
            setOpen(value);
            if (!value) setAction(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{action ? "Confirm order rejection" : "Reject order"}</DialogTitle>
            <DialogDescription>
              {String(data["order_number"] ?? order.external_id)} · The Store will handle rejection
              and the reason notification{" "}
              {isBot(data)
                ? "via Telegram chat (no customer email required). Send the rejection reason in plain English."
                : "via email and store account. Send the rejection reason in plain English."}
            </DialogDescription>
          </DialogHeader>
          {action ? (
            <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border p-3 text-sm">
              {action.reason}
            </p>
          ) : (
            <form
              id={`reject-${order.external_id}`}
              onSubmit={(event) => {
                event.preventDefault();
                const parsed = ActionSchema.safeParse({
                  action: "reject",
                  order_id: order.external_id,
                  reason,
                  request_id:
                    retry.current?.reason === reason.trim()
                      ? retry.current.request_id
                      : crypto.randomUUID(),
                });
                if (!parsed.success || parsed.data.action !== "reject") {
                  setError("Enter a reason of 1–500 characters.");
                  return;
                }
                setError(null);
                setAction(parsed.data);
              }}
            >
              <Label htmlFor={`reject-reason-${order.external_id}`}>Rejection reason</Label>
              <Textarea
                id={`reject-reason-${order.external_id}`}
                className="mt-2"
                required
                rows={5}
                maxLength={500}
                placeholder="Write the rejection reason in plain English…"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <p className="mt-2 text-xs text-muted-foreground">{reason.length}/500</p>
            </form>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (action) setAction(null);
                else setOpen(false);
              }}
            >
              Cancel
            </Button>
            {action ? (
              <Button
                variant="destructive"
                disabled={busy || !eligible}
                onClick={() => void send()}
              >
                {busy ? <LoaderCircle className="animate-spin" /> : <X />}
                {busy ? "Rejecting…" : "Confirm & Reject"}
              </Button>
            ) : (
              <Button
                variant="destructive"
                type="submit"
                form={`reject-${order.external_id}`}
                disabled={!reason.trim() || !eligible}
              >
                Review rejection
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
