import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff } from "lucide-react";
import toast from "react-hot-toast";
import ModalShell from "./ModalShell";

// The language used for voice typing.
// Change this one line to test another language, for example "en-US" or "en-GB".
const SPEECH_LANG = "en-NG";

// Used only if the browser says it does not support SPEECH_LANG.
// Set this to null to turn the retry off (useful when comparing languages in tests).
const BACKUP_LANG = "en-US";

// How many seconds to wait before showing the "nothing recognized yet" hint
const NO_RESULT_HINT_SECONDS = 12;

const getSpeechRecognition = () =>
  window.SpeechRecognition || window.webkitSpeechRecognition || null;

// Android Chrome can repeat text in continuous mode, so it listens one phrase at a time there
const IS_ANDROID = /Android/i.test(navigator.userAgent);

const UNSUPPORTED_MESSAGE =
  "This browser does not support voice typing. Try Google Chrome, Microsoft Edge, or a recent version of Firefox on a computer.";

// Plain-language messages for each error the browser can report
const getErrorMessage = (error) => {
  switch (error) {
    case "not-allowed":
      return "Microphone access was blocked. Click the icon at the left of the address bar, allow the microphone, and try again.";
    case "service-not-allowed":
      return "The browser did not allow speech recognition. In Firefox, open Settings, then AI controls, and make sure Speech recognition is Available. Also allow the one-time download if Firefox asks.";
    case "network":
      return navigator.onLine
        ? "The speech recognition service could not be reached. Try again in a moment."
        : "You are offline. In Chrome, voice typing needs internet. Connect and try again, or type your text instead.";
    case "audio-capture":
      return "No microphone was found. Connect a microphone and try again.";
    case "language-not-supported":
      return "This browser does not support the selected speech language.";
    default:
      return `Speech recognition stopped (${error}). Try again, or use another browser.`;
  }
};

const SpeechToTextModal = ({ editor, selection, onClose }) => {
  const recognitionRef = useRef(null);
  const beginRecognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const hintTimerRef = useRef(null);
  const shouldContinueRef = useRef(false);
  const gotResultRef = useRef(false);
  const startedAtRef = useRef(0);
  const quickEndsRef = useRef(0);
  const langRef = useRef(SPEECH_LANG);
  const transcriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const textareaRef = useRef(null);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [hintMessage, setHintMessage] = useState("");
  const [activeLang, setActiveLang] = useState(SPEECH_LANG);

  const updateTranscript = useCallback((value) => {
    transcriptRef.current = value;
    setTranscript(value);
  }, []);

  const preserveInterimTranscript = useCallback(() => {
    const partial = interimTranscriptRef.current.trim();
    // Only add the leftover words if they are not already at the end of the text
    if (partial && !transcriptRef.current.trim().endsWith(partial))
      updateTranscript(
        [transcriptRef.current.trim(), partial].filter(Boolean).join(" "),
      );
    interimTranscriptRef.current = "";
    setInterimTranscript("");
  }, [updateTranscript]);

  // Stop everything and show an error message
  const failWith = useCallback((message) => {
    shouldContinueRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    window.clearTimeout(hintTimerRef.current);
    setIsListening(false);
    setInterimTranscript("");
    setHintMessage("");
    setErrorMessage(message);
  }, []);

  const beginRecognition = useCallback(() => {
    if (!shouldContinueRef.current) return;
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) {
      failWith(UNSUPPORTED_MESSAGE);
      return;
    }

    const sessionBase = transcriptRef.current.trim();
    const recognition = new SpeechRecognition();
    recognition.lang = langRef.current;
    recognition.continuous = !IS_ANDROID;
    recognition.interimResults = true;

    recognition.onstart = () => setIsListening(true);

    recognition.onresult = (event) => {
      // Words were recognized, so the "nothing yet" hint is no longer needed
      gotResultRef.current = true;
      quickEndsRef.current = 0;
      window.clearTimeout(hintTimerRef.current);
      setHintMessage("");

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
      // These two are normal and need no message
      if (event.error === "aborted" || event.error === "no-speech") return;

      // The browser does not support our language: try the backup language once.
      // onend will restart listening with the new language.
      if (
        event.error === "language-not-supported" &&
        BACKUP_LANG &&
        langRef.current !== BACKUP_LANG
      ) {
        langRef.current = BACKUP_LANG;
        setActiveLang(BACKUP_LANG);
        return;
      }

      failWith(getErrorMessage(event.error));
    };

    recognition.onend = () => {
      preserveInterimTranscript();
      if (!shouldContinueRef.current) {
        setIsListening(false);
        return;
      }

      // If it ends almost at once, 3 times in a row, stop instead of looping forever
      if (Date.now() - startedAtRef.current < 1500) quickEndsRef.current += 1;
      else quickEndsRef.current = 0;
      if (quickEndsRef.current >= 3) {
        failWith(
          "Speech recognition keeps stopping right after it starts. Check your microphone and browser speech settings, or try another browser.",
        );
        return;
      }

      restartTimerRef.current = window.setTimeout(
        () => beginRecognitionRef.current?.(),
        250,
      );
    };

    recognitionRef.current = recognition;
    startedAtRef.current = Date.now();
    try {
      recognition.start();
    } catch {
      failWith(
        "Speech recognition could not start. Press Start listening to try again.",
      );
    }
  }, [failWith, preserveInterimTranscript, updateTranscript]);

  useEffect(() => {
    beginRecognitionRef.current = beginRecognition;
  }, [beginRecognition]);

  const stopListening = () => {
    shouldContinueRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    window.clearTimeout(hintTimerRef.current);
    recognitionRef.current?.stop();
    setIsListening(false);
    setHintMessage("");
  };

  const startListening = () => {
    if (!getSpeechRecognition()) {
      setErrorMessage(UNSUPPORTED_MESSAGE);
      return;
    }
    setErrorMessage("");
    setHintMessage("");
    setInterimTranscript("");
    langRef.current = SPEECH_LANG;
    setActiveLang(SPEECH_LANG);
    gotResultRef.current = false;
    quickEndsRef.current = 0;
    shouldContinueRef.current = true;

    // If nothing is recognized for a while, show a helpful hint
    window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      if (shouldContinueRef.current && !gotResultRef.current) {
        setHintMessage(
          "Still no speech recognized. Speak close to the microphone. On a slow computer, on-device recognition can take a long time to start.",
        );
      }
    }, NO_RESULT_HINT_SECONDS * 1000);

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
      window.clearTimeout(hintTimerRef.current);
      document.removeEventListener("keydown", onKeyDown);
      shouldContinueRef.current = false;
      recognitionRef.current?.abort();
      previousFocus?.focus?.();
    };
  }, []);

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
        <span className="text-xs text-text-muted">Language: {activeLang}</span>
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
        Whether voice typing needs internet depends on your browser. In Chrome
        the audio is sent to an online service. Some browsers, such as recent
        versions of Firefox, can recognize speech on your device after a
        one-time download.
      </p>
      {hintMessage && (
        <p className="mt-3 text-sm text-text-secondary" role="status">
          {hintMessage}
        </p>
      )}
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
