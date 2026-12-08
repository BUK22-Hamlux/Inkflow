import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

const DISMISS_KEY = "inkflow-pwa-install-dismissed";

const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;

const PwaInstallPrompt = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    if (isInstalled()) return undefined;
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") return undefined;
    } catch {
      // Storage can be blocked; the prompt can still be shown.
    }

    const onPrompt = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };
    const onInstalled = () => setDeferredPrompt(null);

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (choice.outcome !== "accepted") {
      try {
        localStorage.setItem(DISMISS_KEY, "1");
      } catch {
        // Ignore storage failures.
      }
    }
  };

  const dismiss = () => {
    setDeferredPrompt(null);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore storage failures.
    }
  };

  if (!deferredPrompt) return null;

  return (
    <aside className="pwa-update-prompt" role="status">
      <span>Install Inkflow for offline writing.</span>
      <button type="button" onClick={install}>
        <Download size={15} aria-hidden="true" />
        Install
      </button>
      <button
        type="button"
        className="pwa-update-dismiss"
        onClick={dismiss}
        aria-label="Dismiss install notice"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </aside>
  );
};

export default PwaInstallPrompt;
