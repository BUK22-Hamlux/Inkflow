import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff } from "lucide-react";
import toast from "react-hot-toast";
import ModalShell from "./ModalShell";

const getSpeechRecognition = () =>
  window.SpeechRecognition || window.webkitSpeechRecognition || null;

const ERROR_MESSAGES = {
  "not-allowed":
    "Microphone access was blocked. Allow microphone access in your browser settings and try again.",
  "service-not-allowed":
    "The browser did not allow its speech recognition service to start.",
  network:
    "Speech recognition could not reach its service. Check your internet connection.",
  "no-speech": "",
  "language-not-supported":
    "Speech recognition does not support the selected browser language.",
};

const SpeechToTextModal = ({ editor, selection, onClose }) => {
  const recognitionRef = useRef(null);
  const beginRecognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const shouldContinueRef = useRef(false);
  const transcriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const textareaRef = useRef(null);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const updateTranscript = useCallback((value) => {
    transcriptRef.current = value;
    setTranscript(value);
  }, []);

  const preserveInterimTranscript = useCallback(() => {
    const partial = interimTranscriptRef.current.trim();
    if (partial)
      updateTranscript(
        [transcriptRef.current.trim(), partial].filter(Boolean).join(" "),
      );
    interimTranscriptRef.current = "";
    setInterimTranscript("");
  }, [updateTranscript]);

  const beginRecognition = useCallback(() => {
    if (!shouldContinueRef.current || !navigator.onLine) return;
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) {
      shouldContinueRef.current = false;
      setIsListening(false);
      setErrorMessage(
        "This browser does not support voice typing. Try a supported browser such as Chrome or Edge.",
      );
      return;
    }

    const sessionBase = transcriptRef.current.trim();
    const recognition = new SpeechRecognition();
    recognition.lang = "en-NG";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += `${result[0].transcript} `;
        else interimText += result[0].transcript;
      }
      const combined = [sessionBase, finalText.trim()]
        .filter(Boolean)
        .join(" ");
      updateTranscript(combined);
      interimTranscriptRef.current = interimText;
      setInterimTranscript(interimText);
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted" || event.error === "no-speech") return;
      shouldContinueRef.current = false;
      setIsListening(false);
      setInterimTranscript("");
      setErrorMessage(
        ERROR_MESSAGES[event.error] ||
          `Speech recognition stopped: ${event.error}.`,
      );
    };
    recognition.onend = () => {
      preserveInterimTranscript();
      if (!shouldContinueRef.current || !navigator.onLine) {
        setIsListening(false);
        return;
      }
      restartTimerRef.current = window.setTimeout(
        () => beginRecognitionRef.current?.(),
        250,
      );
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      shouldContinueRef.current = false;
      setIsListening(false);
      setErrorMessage(
        "Speech recognition could not restart. Press Start listening to try again.",
      );
    }
  }, [preserveInterimTranscript, updateTranscript]);
  useEffect(() => {
    beginRecognitionRef.current = beginRecognition;
  }, [beginRecognition]);

  const stopListening = () => {
    shouldContinueRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    recognitionRef.current?.stop();
    setIsListening(false);
  };

  const startListening = () => {
    if (!navigator.onLine) {
      setErrorMessage("Connect to the internet before starting voice typing.");
      return;
    }
    if (!getSpeechRecognition()) {
      setErrorMessage(
        "This browser does not support voice typing. Try a supported browser such as Chrome or Edge.",
      );
      return;
    }
    setErrorMessage("");
    setInterimTranscript("");
    shouldContinueRef.current = true;
    beginRecognition();
  };

  useEffect(() => {
    const previousFocus = document.activeElement;
    const focusTimer = window.setTimeout(() => textareaRef.current?.focus(), 0);
    const onKeyDown = (event) => {
      if (event.key !== "Tab") return;
      const dialog = document.querySelector(
        '[role="dialog"][aria-label="Voice dictation"]',
      );
      const focusable = dialog?.querySelectorAll(
        "button:not([disabled]), textarea:not([disabled])",
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(restartTimerRef.current);
      document.removeEventListener("keydown", onKeyDown);
      shouldContinueRef.current = false;
      recognitionRef.current?.abort();
      previousFocus?.focus?.();
    };
  }, [preserveInterimTranscript]);

  useEffect(() => {
    const handleOffline = () => {
      shouldContinueRef.current = false;
      window.clearTimeout(restartTimerRef.current);
      recognitionRef.current?.abort();
      setIsListening(false);
      preserveInterimTranscript();
      setErrorMessage(
        "The internet connection was lost. Listening stopped; your recognized text is still here.",
      );
    };
    window.addEventListener("offline", handleOffline);
    return () => window.removeEventListener("offline", handleOffline);
  }, [preserveInterimTranscript]);

  const insertTranscript = () => {
    const text = transcript.trim();
    if (!text || !editor || editor.isDestroyed) return;
    const safeHtml = text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replace(/\r?\n/g, "<br>");
    editor.chain().focus().insertContentAt(selection, safeHtml).run();
    toast.success("Transcription added to the document.");
    onClose();
  };

  const visibleTranscript = [transcript, interimTranscript]
    .filter(Boolean)
    .join(transcript && interimTranscript ? " " : "");

  return (
    <ModalShell title="Voice dictation" onClose={onClose} width="max-w-xl">
      <p id="voice-dictation-help" className="mb-3 text-sm text-text-secondary">
        Speech appears as you talk and continues through short pauses. Stop
        listening to review or correct it, then add it at your cursor.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!isListening ? (
          <button
            type="button"
            onClick={startListening}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-accent-primary px-3 text-sm font-medium text-text-on-accent hover:bg-accent-primary-hover"
          >
            <Mic size={16} aria-hidden="true" />
            Start listening
          </button>
        ) : (
          <button
            type="button"
            onClick={stopListening}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-input px-3 text-sm font-medium text-text-primary hover:bg-accent-secondary"
          >
            <MicOff size={16} aria-hidden="true" />
            Stop listening
          </button>
        )}
        <span
          className="text-sm text-text-secondary"
          role="status"
          aria-live="polite"
        >
          {isListening
            ? "Listening. Pauses will not stop dictation."
            : "Not listening"}
        </span>
      </div>
      <label
        htmlFor="voice-transcript"
        className="mb-1 block text-sm font-medium text-text-primary"
      >
        Live transcription
      </label>
      <textarea
        ref={textareaRef}
        id="voice-transcript"
        value={visibleTranscript}
        onChange={(event) => updateTranscript(event.target.value)}
        disabled={isListening}
        aria-describedby="voice-dictation-help voice-transcript-live"
        placeholder={
          isListening
            ? "Your recognized words will appear here…"
            : "Start listening to dictate text, or edit the transcription here."
        }
        rows={7}
        className="w-full resize-y rounded-md border border-border-input bg-app p-3 text-sm text-text-primary outline-none focus:border-accent-primary disabled:opacity-75"
      />
      <p
        id="voice-transcript-live"
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        {interimTranscript ? `Recognizing: ${interimTranscript}` : ""}
      </p>
      <p className="mt-2 text-xs text-text-muted">
        Voice typing needs an internet connection. Your browser may send audio
        to its speech recognition service; transcription is not available
        offline in this mode.
      </p>
      {errorMessage && (
        <p className="mt-3 text-sm text-red-600" role="alert">
          {errorMessage}
        </p>
      )}
      <div className="mt-4 flex flex-col-reverse justify-end gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onClose}
          className="min-h-10 rounded-md border border-border-input px-4 text-sm text-text-primary hover:bg-accent-secondary"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={insertTranscript}
          disabled={!transcript.trim() || isListening}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-accent-primary px-4 text-sm font-medium text-text-on-accent hover:bg-accent-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Check size={16} aria-hidden="true" />
          Add to document
        </button>
      </div>
    </ModalShell>
  );
};

export default SpeechToTextModal;
