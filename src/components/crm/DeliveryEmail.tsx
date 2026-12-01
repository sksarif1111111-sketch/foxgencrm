import { useState } from "react";
import { AlertTriangle, LoaderCircle, Mail, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  allowedAction,
  deliveryEmails,
  isBot,
  orderData,
  type FoxgenAction,
  type FoxgenOrder,
} from "@/lib/foxgen-orders";

export function DeliveryEmail({
  emails,
  compact = false,
  data,
}: {
  emails: string[];
  compact?: boolean;
  data?: Record<string, unknown>;
}) {
  if (!emails.length && data && (isBot(data) || !!data["telegram_user_id"])) {
    const raw = data["telegram_username"] ?? data["username"] ?? data["customer_username"];
    const user = typeof raw === "string" && raw.trim() ? `@${raw.trim().replace(/^@/, "")}` : "";
    return (
      <p className="flex items-start gap-2 text-sm font-semibold text-primary">
        <Send className="mt-0.5 size-4 shrink-0" />
        Telegram Chat Delivery{user ? ` (${user})` : ""}
      </p>
    );
  }
  if (!emails.length)
    return (
      <p
        role="status"
        className="flex items-start gap-2 text-sm font-semibold text-warning-foreground"
      >
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        No email provided
      </p>
    );
  return (
    <div
      className={
        compact
          ? "min-w-0 text-sm font-semibold text-primary"
          : "min-w-0 border-l-2 border-primary bg-accent/50 p-3"
      }
    >
      {!compact && (
        <p className="mb-1 flex items-center gap-2 text-xs font-bold text-muted-foreground">
          <Mail className="size-4 shrink-0 text-primary" />
          Recent / Delivery Email
        </p>
      )}
      {emails.map((email) => (
        <p key={email} className="break-all font-semibold text-primary">
          {email}
        </p>
      ))}
    </div>
  );
}

export function EmailDeliveryButton({
  order,
  disabled,
  busy,
  onSend,
}: {
  order: FoxgenOrder;
  disabled: boolean;
  busy: boolean;
  onSend: (
    input: Omit<Extract<FoxgenAction, { action: "deliver_email" }>, "request_id">,
  ) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const d = orderData(order.data);
  const emails = deliveryEmails(d);
  const canSend = emails.length > 0 && allowedAction("deliver_email", order);
  return (
    <>
      <Button disabled={disabled || busy || !canSend} onClick={() => setOpen(true)}>
        <Mail />
        {busy ? "Sending email…" : "Deliver via Email"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Confirm email delivery</DialogTitle>
            <DialogDescription>
              Send this order’s access credentials and delivery material through the Store to the
              delivery emails below.
            </DialogDescription>
          </DialogHeader>
          <p className="break-all text-sm font-semibold">
            {String(d["order_number"] ?? order.external_id)}
          </p>
          <DeliveryEmail emails={emails} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={disabled || busy || !canSend}
              onClick={async () => {
                if (!canSend) return;
                await onSend({ action: "deliver_email", order_id: order.external_id });
                setOpen(false);
              }}
            >
              {busy ? <LoaderCircle className="animate-spin" /> : <Mail />}Confirm & Send Email
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
