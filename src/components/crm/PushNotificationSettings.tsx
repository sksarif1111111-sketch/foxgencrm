import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, BellOff, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  getPushConfig,
  removePushSubscription,
  savePushSubscription,
  sendTestPushNotification,
} from "@/lib/push.functions";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function PushNotificationSettings() {
  const qc = useQueryClient();
  const fetchConfig = useServerFn(getPushConfig);
  const saveSub = useServerFn(savePushSubscription);
  const removeSub = useServerFn(removePushSubscription);
  const sendTest = useServerFn(sendTestPushNotification);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [subscribedEndpoint, setSubscribedEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const config = useQuery({
    queryKey: ["push-config"],
    queryFn: () => fetchConfig(),
  });

  useEffect(() => {
    const ok =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setSupported(ok);
    if (!ok) return;
    setPermission(Notification.permission);
    navigator.serviceWorker
      .getRegistration("/push-sw.js")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setSubscribedEndpoint(sub?.endpoint ?? null))
      .catch(() => setSubscribedEndpoint(null));
  }, []);

  async function enableNotifications() {
    if (!supported || !config.data?.publicKey) {
      toast.error("Push notifications are not configured on the server yet.");
      return;
    }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        toast.error("Notification permission was not granted.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.data.publicKey),
        });
      }
      const p256dh = arrayBufferToBase64Url(sub.getKey("p256dh"));
      const auth = arrayBufferToBase64Url(sub.getKey("auth"));
      if (!p256dh || !auth) {
        toast.error("Could not read browser push keys. Try again.");
        return;
      }
      await saveSub({
        data: {
          endpoint: sub.endpoint,
          p256dh,
          auth,
          userAgent: navigator.userAgent.slice(0, 280),
        },
      });
      setSubscribedEndpoint(sub.endpoint);
      await qc.invalidateQueries({ queryKey: ["push-config"] });
      toast.success("Push notifications enabled on this device");
    } catch {
      toast.error("Could not enable push notifications on this device.");
    } finally {
      setBusy(false);
    }
  }

  async function disableNotifications() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/push-sw.js");
      const sub = await reg?.pushManager.getSubscription();
      const endpoint = sub?.endpoint ?? subscribedEndpoint;
      if (sub) await sub.unsubscribe();
      if (endpoint) await removeSub({ data: { endpoint } });
      setSubscribedEndpoint(null);
      await qc.invalidateQueries({ queryKey: ["push-config"] });
      toast.success("Push notifications disabled on this device");
    } catch {
      toast.error("Could not disable push notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    setTesting(true);
    try {
      const result = await sendTest();
      if (result.sent > 0)
        toast.success(
          `Test notification sent (${result.sent} device${result.sent === 1 ? "" : "s"})`,
        );
      else toast.error("No active devices received the test notification.");
      await qc.invalidateQueries({ queryKey: ["push-config"] });
    } catch {
      toast.error("Could not send test notification.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Bell className="size-4 text-primary" />
          Phone & browser notifications
        </h2>
        {subscribedEndpoint ? (
          <Badge variant="success">Enabled on this device</Badge>
        ) : permission === "denied" ? (
          <Badge variant="danger">Blocked in browser</Badge>
        ) : (
          <Badge variant="warning">Not enabled</Badge>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Get a Web Push alert when a new Foxy AI Hub Store order is waiting for payment approval,
        even when the CRM is closed.
      </p>
      {supported === false ? (
        <p className="text-sm text-muted-foreground">
          This browser does not support Web Push notifications. On iPhone, add Foxy AI Hub to your
          Home Screen first.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {!subscribedEndpoint ? (
            <Button
              disabled={
                busy || config.isPending || !config.data?.configured || permission === "denied"
              }
              onClick={enableNotifications}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Bell />}
              {busy ? "Enabling…" : "Enable notifications"}
            </Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={disableNotifications}>
                {busy ? <Loader2 className="animate-spin" /> : <BellOff />}
                Disable on this device
              </Button>
              <Button variant="secondary" disabled={testing} onClick={runTest}>
                {testing ? <Loader2 className="animate-spin" /> : <Send />}
                Send test notification
              </Button>
            </>
          )}
          {config.data && config.data.deviceCount > 0 && (
            <span className="text-xs text-muted-foreground">
              {config.data.deviceCount} subscribed device{config.data.deviceCount === 1 ? "" : "s"}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
