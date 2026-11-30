import { useEffect, useRef, useState } from "react";
import { ChevronDown, Mic, Sparkles } from "lucide-react";
import toast from "react-hot-toast";

const getSpeechRecognition = () =>
  typeof window === "undefined"
    ? null
    : window.SpeechRecognition || window.webkitSpeechRecognition || null;

const VoiceInputButton = ({ editor, onOpen, onOpenAi }) => {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const supported = Boolean(getSpeechRecognition());
  const unavailableReason = !isOnline
    ? "Connect to the internet to use voice typing."
    : !supported
      ? "Voice typing is not supported by this browser. Try a supported browser such as Chrome or Edge."
      : !window.isSecureContext
        ? "Voice typing requires a secure page (HTTPS)."
      : !editor
        ? "Open a document before using voice typing."
        : "";

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setIsMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setIsMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const handleClick = () => {
    if (unavailableReason) {
      toast.error(unavailableReason);
      return;
    }
    setIsMenuOpen(false);
    onOpen();
  };

  return (
    <div ref={menuRef} className="relative">
      {isMenuOpen && (
        <div role="group" aria-label="Writing tools" className="absolute bottom-full left-1/2 mb-2 w-52 -translate-x-1/2 rounded-lg border border-border-toolbar bg-toolbar p-1 shadow-modal">
          <button type="button" onClick={handleClick} aria-disabled={Boolean(unavailableReason)} title={unavailableReason || "Voice typing"} className={`flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm ${unavailableReason ? "text-text-muted" : "text-text-primary hover:bg-accent-secondary"}`}>
            <Mic size={17} aria-hidden="true" />
            <span>Voice typing</span>
            {unavailableReason && <span className="sr-only">Unavailable: {unavailableReason}</span>}
          </button>
          <button type="button" onClick={() => { setIsMenuOpen(false); onOpenAi?.(); }} className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm text-text-primary hover:bg-accent-secondary">
            <Sparkles size={17} aria-hidden="true" />
            <span>AI assistant</span>
          </button>
        </div>
      )}
      <button type="button" aria-haspopup="menu" aria-expanded={isMenuOpen} onClick={() => setIsMenuOpen((open) => !open)} aria-label="Open writing tools" title="Voice typing and AI assistant" className="flex min-h-12 items-center gap-2 rounded-full border border-border-toolbar bg-toolbar px-4 text-sm font-medium text-text-primary shadow-modal hover:bg-accent-secondary">
        <Mic size={18} aria-hidden="true" />
        <span className="hidden sm:inline">Write</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <span className="sr-only" role="status" aria-live="polite">{unavailableReason}</span>
    </div>
  );
};

export default VoiceInputButton;
