import { useEffect, useState } from "react";
import { Download, Monitor, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const update = () =>
      setInstalled(media.matches || ("standalone" in navigator && navigator.standalone === true));
    update();
    setIos(
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    );
    setDesktop(!window.matchMedia("(pointer: coarse)").matches);
    const capture = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const complete = () => {
      setInstalled(true);
      setPrompt(null);
      setOpen(false);
    };
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", complete);
    media.addEventListener("change", update);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", complete);
      media.removeEventListener("change", update);
    };
  }, []);
  async function install() {
    if (!prompt || busy) return;
    setBusy(true);
    setError(false);
    try {
      await prompt.prompt();
      const result = await prompt.userChoice;
      setPrompt(null);
      if (result.outcome === "accepted") setOpen(false);
    } catch {
      setError(true);
      setPrompt(null);
    } finally {
      setBusy(false);
    }
  }
  if (installed)
    return compact ? null : (
      <p role="status" className="text-sm font-semibold text-success">
        Foxy AI Hub is installed on this device.
      </p>
    );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size={compact ? "icon" : "default"}
          title="Install Foxy AI Hub"
          aria-label="Install Foxy AI Hub"
        >
          {desktop ? <Monitor /> : <Smartphone />}
          {!compact && (desktop ? "Download desktop app" : "Install Foxy AI Hub")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {desktop ? "Install Foxy AI Hub on your computer" : "Add Foxy AI Hub to your phone"}
          </DialogTitle>
          <DialogDescription>
            {desktop
              ? "Open https://foxgencrm.lovable.app in Chrome or Microsoft Edge on Windows or Mac."
              : `Open https://foxgencrm.lovable.app in ${ios ? "Safari" : "Chrome"} on your phone.`}
          </DialogDescription>
        </DialogHeader>
        {desktop ? (
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            <li>
              Click the <strong>install icon</strong> at the right end of the address bar, or open
              the browser’s ⋮ menu.
            </li>
            <li>
              Choose <strong>Install Foxy AI Hub</strong> (Edge: Apps → Install this site as an
              app).
            </li>
            <li>It opens in its own window and gets a desktop / Start menu / Dock icon.</li>
          </ol>
        ) : (
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            <li>{ios ? "Tap Share in Safari." : "Open the browser’s ⋮ menu."}</li>
            <li>
              Choose <strong>Add to Home Screen</strong>
              {!ios && " or Install app"}.
            </li>
            <li>
              Confirm <strong>Foxy AI Hub</strong>, then open its icon and sign in.
            </li>
          </ol>
        )}
        <p className="text-sm text-muted-foreground">
          An internet connection is required to review payments and deliver orders.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Use the browser menu above to add the app.
          </p>
        )}
        {prompt && (
          <Button onClick={install} disabled={busy}>
            <Download />
            {busy ? "Opening…" : desktop ? "Download desktop app" : "Install app"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
