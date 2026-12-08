import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

const PwaUpdatePrompt = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const showPrompt = () => setIsVisible(true);
    window.addEventListener("inkflow:pwa-update", showPrompt);
    return () => window.removeEventListener("inkflow:pwa-update", showPrompt);
  }, []);

  const applyUpdate = async () => {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration?.waiting) return setIsVisible(false);

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      () => window.location.reload(),
      { once: true },
    );
    registration.waiting.postMessage({ type: "SKIP_WAITING" });
  };

  if (!isVisible) return null;

  return (
    <aside className="pwa-update-prompt" role="status" aria-live="polite">
      <span>A new Inkflow version is ready.</span>
      <button type="button" onClick={applyUpdate} aria-label="Refresh Inkflow to update">
        <RefreshCw size={15} aria-hidden="true" />
        Refresh
      </button>
      <button
        type="button"
        className="pwa-update-dismiss"
        onClick={() => setIsVisible(false)}
        aria-label="Dismiss update notice"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </aside>
  );
};

export default PwaUpdatePrompt;
