import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { Megaphone, RefreshCw, Send, Users } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/crm/PageHeader";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOnlineStatus } from "@/hooks/use-online-status";
import {
  ANNOUNCEMENT_MAX_LENGTH,
  announcementCountdown,
  announcementPreview,
  nextAnnouncementAt,
  type Announcement,
} from "@/lib/announcements";
import {
  getAnnouncementAudience,
  getAnnouncements,
  sendAnnouncement,
} from "@/lib/announcements.functions";

export const Route = createFileRoute("/_authenticated/announcements")({
  head: () => ({
    meta: [
      { title: "Broadcast to Bot Users — Foxy AI Hub" },
      {
        name: "description",
        content: "Send owner-approved announcements to eligible Foxy AI Hub Telegram bot users.",
      },
      { property: "og:title", content: "Broadcast to Bot Users — Foxy AI Hub" },
      {
        property: "og:description",
        content: "Send owner-approved announcements to eligible Foxy AI Hub Telegram bot users.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AnnouncementsPage,
});

function AnnouncementsPage() {
  const online = useOnlineStatus();
  const qc = useQueryClient();
  const loadAudience = useServerFn(getAnnouncementAudience);
  const loadHistory = useServerFn(getAnnouncements);
  const send = useServerFn(sendAnnouncement);
  const [message, setMessage] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const audience = useQuery({
    queryKey: ["announcements", "audience"],
    queryFn: () => loadAudience(),
    staleTime: 60000,
    retry: false,
  });
  const history = useQuery({
    queryKey: ["announcements", "history"],
    queryFn: () => loadHistory(),
  });
  const eligible = audience.data?.ok ? audience.data.eligibleCount : null;
  const broadcastsPaused = audience.data?.ok && audience.data.broadcastsEnabled === false;
  const rateTarget = nextAnnouncementAt(history.data?.lastSentAt, now);
  const invalid = !message.trim() || message.trim().length > ANNOUNCEMENT_MAX_LENGTH;

  async function confirmSend() {
    const clean = message.trim();
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    setError(null);
    try {
      const result = await send({ data: { message: clean, request_id: id } });
      if (!result.ok) {
        setError(result.error);
        setConfirm(false);
        await qc.invalidateQueries({ queryKey: ["announcements"] });
        return;
      }
      toast.success(
        "queued" in result && result.queued
          ? "quietHours" in result && result.quietHours
            ? `Announcement queued for ${result.eligibleCount} users (will deliver after quiet hours)`
            : `Announcement queued for ${result.eligibleCount} bot users`
          : `Sent to ${result.sentCount} users, ${result.blockedCount} blocked, ${result.failedCount} failed`,
      );
      setMessage("");
      setRequestId(null);
      setConfirm(false);
      await qc.invalidateQueries({ queryKey: ["announcements"] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the announcement.");
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }

  function retry(row: Announcement) {
    setMessage(row.message);
    setRequestId(row.request_id);
    setError(null);
    setConfirm(true);
  }

  return (
    <>
      <PageHeader
        title="Broadcast to Bot Users"
        description="Send one plain-text announcement to eligible Telegram bot users through Foxy AI Hub Store."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="rounded-lg border bg-card p-4 shadow-card sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-md bg-secondary text-primary">
              <Megaphone className="size-5" />
            </span>
            <div>
              <h2 className="font-extrabold">New announcement</h2>
              <p className="text-sm text-muted-foreground">
                One successful broadcast per 24 hours.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="announcement-message">Message</Label>
              <span className="figure text-xs text-muted-foreground" aria-live="polite">
                {message.length}/{ANNOUNCEMENT_MAX_LENGTH}
              </span>
            </div>
            <Textarea
              id="announcement-message"
              value={message}
              maxLength={ANNOUNCEMENT_MAX_LENGTH}
              onChange={(event) => {
                setMessage(event.target.value);
                setRequestId(null);
                setError(null);
              }}
              placeholder="Write your announcement for Telegram bot users…"
              className="min-h-44 resize-y"
              disabled={Boolean(rateTarget) || busy}
            />
          </div>
          {rateTarget && (
            <p className="mt-4 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm font-semibold text-warning-foreground">
              Next announcement available in {announcementCountdown(rateTarget, now)}
            </p>
          )}
          {!online && (
            <p role="alert" className="mt-4 text-sm font-semibold text-destructive">
              Reconnect to the internet before broadcasting.
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error} You can retry the unchanged message safely.
            </p>
          )}
          <Button
            className="mt-5 min-h-11 w-full sm:w-auto"
            disabled={
              invalid ||
              busy ||
              Boolean(rateTarget) ||
              !online ||
              Boolean(broadcastsPaused) ||
              eligible === null ||
              eligible === 0
            }
            onClick={() => {
              setError(null);
              setConfirm(true);
            }}
          >
            <Send /> Send to All Bot Users
          </Button>
          {eligible === 0 && (
            <p className="mt-3 text-sm text-muted-foreground">There are no eligible bot users.</p>
          )}
          {broadcastsPaused && (
            <p role="alert" className="mt-3 text-sm font-semibold text-destructive">
              Broadcasts are paused in the Store Admin. Resume them before sending.
            </p>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-lg border bg-card p-4 shadow-card sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-extrabold">
                <Users className="size-4 text-primary" /> Eligible audience
              </h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Refresh eligible audience"
                disabled={audience.isFetching}
                onClick={() => audience.refetch()}
              >
                <RefreshCw className={audience.isFetching ? "animate-spin" : undefined} />
              </Button>
            </div>
            {audience.isPending ? (
              <p className="mt-3 text-sm text-muted-foreground">Checking Store audience…</p>
            ) : audience.data?.ok ? (
              <>
                <p className="figure mt-3 text-3xl font-extrabold">{audience.data.eligibleCount}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {audience.data.blockedCount} blocked · {audience.data.optedOutCount} opted out
                </p>
                {audience.data.quietHours && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Quiet hours active — queued broadcasts deliver once quiet hours end.
                  </p>
                )}
              </>
            ) : (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {audience.data?.error ?? "The Store audience is unavailable."}
              </p>
            )}
          </section>

          <section className="rounded-lg border bg-card p-4 shadow-card sm:p-5">
            <h2 className="font-extrabold">Telegram preview</h2>
            <div className="mt-4 rounded-lg bg-muted p-3">
              <div className="ml-auto max-w-[92%] rounded-lg rounded-br-sm bg-primary p-3 text-primary-foreground shadow-sm">
                <p className="mb-1 text-xs font-bold opacity-90">Foxy AI Hub</p>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {message.trim() || "Your announcement will appear here."}
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Sent as plain text. Blocked users and promotion opt-outs are excluded by the Store.
            </p>
          </section>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="mb-4 text-lg font-extrabold">Announcement history</h2>
        {history.isPending ? (
          <p className="text-sm text-muted-foreground">Loading history…</p>
        ) : history.error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load announcement history.
          </p>
        ) : !history.data?.rows.length ? (
          <p className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
            No announcements sent yet.
          </p>
        ) : (
          <div className="space-y-3">
            {history.data.rows.map((row) => {
              const isQueued =
                row.status === "sent" &&
                row.eligible_count > 0 &&
                row.sent_count === 0 &&
                row.blocked_count === 0 &&
                row.failed_count === 0;
              return (
              <article key={row.id} className="rounded-lg border bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{announcementPreview(row.message)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {format(new Date(row.sent_at), "d MMM yyyy, h:mm a")}
                    </p>
                  </div>
                  <Badge
                    variant={
                      row.status === "sent"
                        ? "success"
                        : row.status === "failed"
                          ? "destructive"
                          : "warning"
                    }
                  >
                    {isQueued ? "queued" : row.status}
                  </Badge>
                </div>
                {isQueued ? (
                  <p className="mt-3 rounded-md bg-secondary p-2.5 text-sm text-muted-foreground">
                    Queued for <span className="figure font-extrabold text-foreground">{row.eligible_count}</span> eligible users — Store delivers in the background.
                  </p>
                ) : (
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
                    <div className="rounded-md bg-secondary p-2">
                      <p className="figure font-extrabold">{row.sent_count}</p>
                      <p className="text-xs text-muted-foreground">Sent</p>
                    </div>
                    <div className="rounded-md bg-secondary p-2">
                      <p className="figure font-extrabold">{row.blocked_count}</p>
                      <p className="text-xs text-muted-foreground">Blocked</p>
                    </div>
                    <div className="rounded-md bg-secondary p-2">
                      <p className="figure font-extrabold">{row.failed_count}</p>
                      <p className="text-xs text-muted-foreground">Failed</p>
                    </div>
                  </div>
                )}
                {row.status !== "sent" && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4"
                    disabled={busy || Boolean(rateTarget) || !online}
                    onClick={() => retry(row)}
                  >
                    Retry same request
                  </Button>
                )}
              </article>
              );
            })}
          </div>
        )}
      </section>

      <AlertDialog open={confirm} onOpenChange={(open) => !busy && setConfirm(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send this announcement to all bot users?</AlertDialogTitle>
            <AlertDialogDescription>
              This will send to {eligible ?? "the eligible"} users who haven&apos;t blocked the bot
              or opted out of promotions.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm">
            {message.trim()}
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void confirmSend();
              }}
            >
              {busy ? "Sending…" : requestId ? "Retry same request" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
