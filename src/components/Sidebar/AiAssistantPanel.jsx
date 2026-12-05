import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Check, Coins, Copy, History, LoaderCircle, Mic, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import toast from "react-hot-toast";
import AiCreditPurchaseModal from "../Modals/AiCreditPurchaseModal";
import { useAuth } from "../../context/AuthContext";
import { useEditorContext } from "../../context/EditorContext";
import useDialog from "../../hooks/useDialog";
import { estimateAiUsage, generateAiDraft, getAiCreditBalance, getAiCreditConfig, initializeAiCreditPurchase } from "../../lib/api";

const escapeText = (text) => text
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replace(/\r?\n/g, "<br>");

const historyKey = (userId, documentId) => `inkflow-ai-history:${userId}:${documentId || "new"}`;
const createId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const preview = (value, length = 64) => value.length > length ? `${value.slice(0, length).trim()}…` : value;
const INSERT_INTENT = /\b(write|draft|generate|create|compose|rewrite|revise|reword|expand|shorten|summari[sz]e|proofread|continue|finish|format|turn\s.+\sinto)\b/i;
const REVISION_INTENT = /\b(make\s+(it|this|the\s+(draft|text|letter|email|paragraph))|change\s+(it|this|the\s+(draft|text|letter|email|paragraph))|can\s+you\s+(make|change|revise|edit|expand|shorten|add|remove|include|replace|continue|finish)|not\s+less\s+than|at\s+least\s+\d+\s+words|more\s+(formal|detailed|concise|professional)|shorter|longer)\b/i;

const migrateHistory = (saved) => {
  if (!Array.isArray(saved)) return [];
  if (saved.every((item) => Array.isArray(item.messages))) return saved;
  return saved.map((item) => ({
    id: item.id || createId(),
    title: item.prompt || "Previous conversation",
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: item.createdAt || new Date().toISOString(),
    messages: [
      { id: createId(), role: "user", content: item.prompt || "", createdAt: item.createdAt },
      { id: createId(), role: "assistant", content: item.response || "", mode: item.mode, accepted: Boolean(item.accepted), createdAt: item.createdAt },
    ],
  })).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
};

const normalizeConversation = (conversation) => {
  const messages = [];
  let pendingUserMessage = null;
  for (const message of conversation.messages || []) {
    if (message.role === "user") {
      pendingUserMessage = message;
    } else {
      if (pendingUserMessage) messages.push(pendingUserMessage);
      messages.push(message);
      pendingUserMessage = null;
    }
  }
  return {
    ...conversation,
    messages,
    pendingPrompt: pendingUserMessage?.content || conversation.pendingPrompt || "",
  };
};

const isMessageInsertable = (messages, index) => {
  const message = messages[index];
  if (!message || message.role !== "assistant" || message.insertable === false) return false;
  let userIndex = index - 1;
  while (userIndex >= 0 && messages[userIndex].role !== "user") userIndex -= 1;
  if (userIndex < 0) return false;
  const promptText = messages[userIndex].content || "";
  if (INSERT_INTENT.test(promptText)) return true;
  if (!REVISION_INTENT.test(promptText)) return false;
  let previousAssistantIndex = userIndex - 1;
  while (previousAssistantIndex >= 0 && messages[previousAssistantIndex].role !== "assistant") previousAssistantIndex -= 1;
  return previousAssistantIndex >= 0 && isMessageInsertable(messages, previousAssistantIndex);
};

const shouldOfferInsert = (promptText, contextMessages) => {
  if (INSERT_INTENT.test(promptText)) return true;
  if (!REVISION_INTENT.test(promptText)) return false;
  let previousAssistantIndex = contextMessages.length - 1;
  while (previousAssistantIndex >= 0 && contextMessages[previousAssistantIndex].role !== "assistant") previousAssistantIndex -= 1;
  return previousAssistantIndex >= 0 && isMessageInsertable(contextMessages, previousAssistantIndex);
};

const AiAssistantPanel = ({ editor }) => {
  const { user, updateUser } = useAuth();
  const userId = user?.id;
  const { returnToWelcome, currentDocId } = useEditorContext();
  const { confirm } = useDialog();
  const selectionRef = useRef(null);
  const historyRef = useRef([]);
  const promptRef = useRef("");
  const interimRef = useRef("");
  const recognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const purchaseConfigRefreshRef = useRef(false);
  const shouldContinueListeningRef = useRef(false);
  const startRecognitionRef = useRef(null);
  const formRef = useRef(null);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationEstimate, setGenerationEstimate] = useState("");
  const [history, setHistory] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [purchaseConfig, setPurchaseConfig] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editingText, setEditingText] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [copiedMessageId, setCopiedMessageId] = useState(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const storageKey = historyKey(user?.id || user?.email || "guest", currentDocId);
  const selectedConversation = history.find((item) => item.id === selectedId);
  const composerValue = [prompt, interimTranscript].filter(Boolean).join(" ");
  const hasComposerText = Boolean(composerValue.trim());
  const aiCredits = Math.max(0, Number(user?.aiCredits) || 0);
  const hasCreditBalance = Number.isInteger(user?.aiCredits);

  useEffect(() => {
    let savedHistory = [];
    try {
      const storedHistory = localStorage.getItem(storageKey) || "[]";
      savedHistory = migrateHistory(JSON.parse(storedHistory)).map(normalizeConversation);
      if (JSON.stringify(savedHistory) !== storedHistory) {
        localStorage.setItem(storageKey, JSON.stringify(savedHistory));
      }
    } catch {
      savedHistory = [];
    }
    historyRef.current = savedHistory;
    setHistory(savedHistory);
    setSelectedId(savedHistory[0]?.id || null);
    selectionRef.current = null;
    const pendingPrompt = savedHistory[0]?.pendingPrompt || "";
    setPrompt(pendingPrompt);
    promptRef.current = pendingPrompt;
    setError("");
    setShowHistory(false);
    setEditingMessageId(null);
  }, [storageKey]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => {
      setIsOnline(false);
      shouldContinueListeningRef.current = false;
      window.clearTimeout(restartTimerRef.current);
      recognitionRef.current?.stop();
      setIsListening(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      shouldContinueListeningRef.current = false;
      window.clearTimeout(restartTimerRef.current);
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!userId) return undefined;
    let isCurrent = true;
    Promise.all([getAiCreditBalance(), getAiCreditConfig()])
      .then(([aiCredits, config]) => {
        if (!isCurrent) return;
        updateUser({ aiCredits });
        setPurchaseConfig(config);
      })
      .catch((error) => {
        console.error("Could not refresh AI credits:", error.message);
      });
    return () => { isCurrent = false; };
  }, [userId, updateUser]);

  const refreshPurchaseConfig = useCallback(async () => {
    if (purchaseConfigRefreshRef.current) return null;
    purchaseConfigRefreshRef.current = true;
    try {
      const config = await getAiCreditConfig();
      setPurchaseConfig(config);
      return config;
    } finally {
      purchaseConfigRefreshRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!userId || !isPurchaseModalOpen) return undefined;
    let isCurrent = true;
    const refresh = () => refreshPurchaseConfig().catch((error) => {
      if (isCurrent) console.error("Could not refresh AI credit pricing:", error.message);
    });
    const interval = window.setInterval(refresh, 5000);
    const handleFocus = () => { refresh(); };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      isCurrent = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [userId, isPurchaseModalOpen, refreshPurchaseConfig]);

  startRecognitionRef.current = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!shouldContinueListeningRef.current || !SpeechRecognition || !navigator.onLine) return;
    const recognition = new SpeechRecognition();
    recognition.lang = "en-NG";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += `${result[0].transcript} `;
        else interimText += result[0].transcript;
      }
      if (finalText.trim()) {
        const nextPrompt = [promptRef.current.trim(), finalText.trim()].filter(Boolean).join(" ");
        promptRef.current = nextPrompt;
        setPrompt(nextPrompt);
      }
      interimRef.current = interimText;
      setInterimTranscript(interimText);
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted" || event.error === "no-speech") return;
      shouldContinueListeningRef.current = false;
      setIsListening(false);
      setVoiceError(event.error === "not-allowed"
        ? "Allow microphone access in your browser settings."
        : event.error === "network"
          ? "Speech recognition needs an internet connection."
          : `Speech recognition stopped: ${event.error}.`);
    };
    recognition.onend = () => {
      const partial = interimRef.current.trim();
      if (partial) {
        const nextPrompt = [promptRef.current.trim(), partial].filter(Boolean).join(" ");
        promptRef.current = nextPrompt;
        setPrompt(nextPrompt);
        interimRef.current = "";
        setInterimTranscript("");
      }
      if (!shouldContinueListeningRef.current || !navigator.onLine) {
        setIsListening(false);
        return;
      }
      restartTimerRef.current = window.setTimeout(() => startRecognitionRef.current?.(), 250);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      shouldContinueListeningRef.current = false;
      setIsListening(false);
      setVoiceError("Could not start speech recognition. Try again.");
    }
  };

  const stopVoiceInput = () => {
    shouldContinueListeningRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    const partial = interimRef.current.trim();
    if (partial) {
      const nextPrompt = [promptRef.current.trim(), partial].filter(Boolean).join(" ");
      promptRef.current = nextPrompt;
      setPrompt(nextPrompt);
    }
    interimRef.current = "";
    setInterimTranscript("");
    recognitionRef.current?.stop();
    setIsListening(false);
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      stopVoiceInput();
      setVoiceError("");
      return;
    }
    if (!isOnline) {
      setVoiceError("Connect to the internet to use speech input.");
      return;
    }
    if (!window.isSecureContext) {
      setVoiceError("Speech input requires a secure page (HTTPS or localhost).");
      return;
    }
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) {
      setVoiceError("This browser does not support speech recognition. Try Chrome or Edge.");
      return;
    }
    setVoiceError("");
    shouldContinueListeningRef.current = true;
    startRecognitionRef.current?.();
  };

  const saveHistory = (nextHistory) => {
    const ordered = nextHistory.slice().sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    historyRef.current = ordered;
    setHistory(ordered);
    try {
      localStorage.setItem(storageKey, JSON.stringify(ordered));
    } catch {
      toast.error("Could not save AI history on this device.");
    }
  };

  const handleNewChat = () => {
    if (isGenerating) return;
    setSelectedId(null);
    setPrompt("");
    promptRef.current = "";
    setError("");
    setEditingMessageId(null);
    selectionRef.current = editor && !editor.isDestroyed
      ? { from: editor.state.selection.from, to: editor.state.selection.to }
      : null;
  };

  const handlePurchaseProceed = async (credits, expectedPricePerCreditKobo) => {
    try {
      const result = await initializeAiCreditPurchase(credits, expectedPricePerCreditKobo, userId);
      if (!result.authorizationUrl) throw new Error("Paystack did not return a checkout link.");
      localStorage.setItem(`inkflow_pending_ai_purchase:${userId}`, result.reference);
      localStorage.setItem(`inkflow_ai_purchase_owner:${result.reference}`, userId);
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      if (error.data?.config) setPurchaseConfig(error.data.config);
      throw error;
    }
  };

  const openPurchaseModal = async () => {
    try {
      await refreshPurchaseConfig();
    } catch (error) {
      toast.error(error.message || "Could not refresh current purchase settings.");
    } finally {
      setIsPurchaseModalOpen(true);
    }
  };

  const handleGenerate = async (event) => {
    event.preventDefault();
    const dictatedText = interimRef.current.trim();
    const requestedText = [promptRef.current.trim(), dictatedText].filter(Boolean).join(" ");
    if (!user || !requestedText || isGenerating || !hasCreditBalance) return;
    if (aiCredits < 1) {
      openPurchaseModal();
      return;
    }
    if (!editor) return;

    shouldContinueListeningRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    recognitionRef.current?.stop();
    interimRef.current = "";
    setInterimTranscript("");
    setIsListening(false);
    const timestamp = new Date().toISOString();
    const existingConversation = historyRef.current.find((item) => item.id === selectedId);
    const conversationId = existingConversation?.id || createId();
    const userMessage = { id: createId(), role: "user", content: requestedText, createdAt: timestamp };
    const baseConversation = existingConversation || {
      id: conversationId,
      title: requestedText,
      createdAt: timestamp,
      updatedAt: timestamp,
      messages: [],
    };
    const updatedConversation = {
      ...baseConversation,
      updatedAt: timestamp,
      pendingPrompt: "",
      messages: [...baseConversation.messages, userMessage],
    };
    const nextHistory = existingConversation
      ? historyRef.current.map((item) => item.id === conversationId ? updatedConversation : item)
      : [updatedConversation, ...historyRef.current];

    setSelectedId(conversationId);
    saveHistory(nextHistory);
    setPrompt("");
    promptRef.current = "";
    setError("");
    setGenerationEstimate("");
    setIsGenerating(true);
    selectionRef.current = { from: editor.state.selection.from, to: editor.state.selection.to };

    try {
      setGenerationEstimate("Estimating token use…");
      const estimate = await estimateAiUsage(requestedText, updatedConversation.messages);
      if (estimate.maxOutputTokens < 1) {
        const insufficientBalance = new Error("Your balance cannot cover this prompt and a response. Add credits or shorten the conversation.");
        insufficientBalance.status = 402;
        throw insufficientBalance;
      }
      setGenerationEstimate(`Estimated ${estimate.estimatedCredits} credits for ~${estimate.estimatedOutputTokens} response tokens; final charge uses actual token counts.`);
      const result = await generateAiDraft(requestedText, updatedConversation.messages);
      if (Number.isInteger(result.aiCredits)) updateUser({ aiCredits: result.aiCredits });
      const currentConversation = historyRef.current.find((item) => item.id === conversationId);
      if (!currentConversation) return;
      const responseMessage = {
        id: createId(),
        role: "assistant",
        content: result.draft,
        mode: result.mode,
        insertable: shouldOfferInsert(requestedText, updatedConversation.messages.slice(0, -1)),
        creditsCharged: result.creditsCharged,
        usage: result.usage,
        accepted: false,
        createdAt: new Date().toISOString(),
      };
      const completedConversation = {
        ...currentConversation,
        updatedAt: responseMessage.createdAt,
        messages: [...currentConversation.messages, responseMessage],
      };
      saveHistory(historyRef.current.map((item) => item.id === conversationId ? completedConversation : item));
    } catch (requestError) {
      const restoreFailedPrompt = () => {
        const restoredHistory = historyRef.current.flatMap((conversation) => {
          if (conversation.id !== conversationId) return [conversation];
          const messages = conversation.messages.filter((message) => message.id !== userMessage.id);
          if (!existingConversation && messages.length === 0) return [];
          return [{ ...conversation, messages, pendingPrompt: requestedText }];
        });
        saveHistory(restoredHistory);
        if (!restoredHistory.some((conversation) => conversation.id === conversationId)) setSelectedId(null);
        promptRef.current = requestedText;
        setPrompt(requestedText);
      };
      if (requestError.status === 402) {
        restoreFailedPrompt();
        openPurchaseModal();
        setError("");
      } else {
        restoreFailedPrompt();
        setError(requestError.message || "Could not create a response.");
      }
    } finally {
      setIsGenerating(false);
      setGenerationEstimate("");
    }
  };

  const handleSelectHistory = (conversation) => {
    setSelectedId(conversation.id);
    setShowHistory(false);
    setEditingMessageId(null);
    setPrompt(conversation.pendingPrompt || "");
    promptRef.current = conversation.pendingPrompt || "";
    setError("");
    selectionRef.current = editor && !editor.isDestroyed
      ? { from: editor.state.selection.from, to: editor.state.selection.to }
      : null;
  };

  const handleDeleteConversation = async (event, conversation) => {
    event.stopPropagation();
    const confirmed = await confirm({
      title: "Delete conversation?",
      description: `This permanently deletes "${preview(conversation.title || "Conversation", 50)}" and its messages from this device.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!confirmed) return;
    const nextHistory = historyRef.current.filter((item) => item.id !== conversation.id);
    saveHistory(nextHistory);
    if (selectedId === conversation.id) {
      setSelectedId(null);
      setPrompt("");
      promptRef.current = "";
      selectionRef.current = editor && !editor.isDestroyed
        ? { from: editor.state.selection.from, to: editor.state.selection.to }
        : null;
    }
    toast.success("Conversation deleted.");
  };

  const handleInsert = (message) => {
    if (!message.content.trim() || !editor || editor.isDestroyed || !selectionRef.current) return;
    editor.chain().focus().insertContentAt(selectionRef.current, escapeText(message.content.trim())).run();
    const timestamp = new Date().toISOString();
    saveHistory(historyRef.current.map((conversation) => conversation.id === selectedId
      ? {
          ...conversation,
          updatedAt: timestamp,
          messages: conversation.messages.map((item) => item.id === message.id ? { ...item, accepted: true } : item),
        }
      : conversation));
    toast.success("Response inserted into the document.");
  };

  const handleCopyResponse = async (message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.id);
      window.setTimeout(() => setCopiedMessageId((current) => current === message.id ? null : current), 1500);
    } catch {
      toast.error("Could not copy the response. Check your browser clipboard permissions.");
    }
  };

  const saveEditedMessage = () => {
    const timestamp = new Date().toISOString();
    saveHistory(historyRef.current.map((conversation) => conversation.id === selectedId
      ? {
          ...conversation,
          updatedAt: timestamp,
          messages: conversation.messages.map((item) => item.id === editingMessageId ? { ...item, content: editingText } : item),
        }
      : conversation));
    setEditingMessageId(null);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-sidebar">
      <div className="flex shrink-0 items-center justify-between border-b border-border-toolbar px-3 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles size={17} className="shrink-0 text-accent-primary" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold text-text-primary">{selectedConversation?.title ? preview(selectedConversation.title, 28) : "AI assistant"}</h2>
          <span className="shrink-0 rounded border border-border-input px-1.5 py-0.5 text-[10px] font-semibold uppercase text-text-secondary">Gemini</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="hidden text-[10px] text-text-muted sm:inline">{aiCredits} credits</span>
          <button type="button" onClick={openPurchaseModal} aria-label="Buy Inkflow credits" title="Buy Inkflow credits" className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent-primary hover:bg-accent-secondary">
            <Coins size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Buy</span>
          </button>
          <button type="button" onClick={handleNewChat} disabled={isGenerating} aria-label="Start a new conversation" title="New conversation" className="flex h-9 w-9 items-center justify-center rounded-md text-text-secondary hover:bg-accent-secondary disabled:opacity-50">
            <Plus size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setShowHistory(true)} disabled={isGenerating} aria-label="Show conversation history" title="Conversation history" className="flex h-9 w-9 items-center justify-center rounded-md text-text-secondary hover:bg-accent-secondary disabled:opacity-50">
            <History size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {!user ? (
        <div className="m-4 rounded-md border border-border-input p-3" role="note">
          <p className="text-sm text-text-secondary">Sign in to use the AI assistant. AI access will be tied to an account and its available credits.</p>
          <button type="button" onClick={returnToWelcome} className="mt-3 text-sm font-medium text-accent-primary hover:underline">Go to sign in</button>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-label="Current AI conversation" aria-live="polite">
            {selectedConversation?.messages.length ? selectedConversation.messages.map((message, messageIndex) => (
                <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2.5 text-sm leading-6 ${message.role === "user" ? "rounded-br-sm bg-accent-primary text-text-on-accent" : "group rounded-bl-sm border border-border-toolbar bg-editor text-text-primary"}`}>
                  {editingMessageId === message.id ? (
                    <div>
                      <label htmlFor={`ai-edit-${message.id}`} className="sr-only">Edit assistant response</label>
                      <textarea id={`ai-edit-${message.id}`} autoFocus rows={7} value={editingText} onChange={(event) => setEditingText(event.target.value)} className="w-full min-w-[12rem] resize-y bg-transparent outline-none" />
                      <button type="button" onClick={saveEditedMessage} className="mt-2 inline-flex min-h-8 items-center gap-1 rounded-md bg-accent-primary px-2.5 text-xs font-medium text-text-on-accent hover:bg-accent-primary-hover"><Check size={14} aria-hidden="true" /> Save edit</button>
                    </div>
                  ) : (
                    <>
                      <p>{message.content}</p>
                      {message.role === "assistant" && (
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border-toolbar/60 pt-2">
                          <span className="mr-auto text-[10px] text-text-muted">
                            {message.usage
                              ? `${message.creditsCharged} credits · ${message.usage.inputTokens} input + ${message.usage.outputTokens} output + ${message.usage.thinkingTokens} thinking tokens`
                              : message.mode === "gemini" ? "Gemini response" : ""}
                          </span>
                          <button type="button" onClick={() => handleCopyResponse(message)} aria-label={copiedMessageId === message.id ? "Response copied" : "Copy response"} title={copiedMessageId === message.id ? "Copied" : "Copy response"} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary opacity-100 hover:bg-accent-secondary hover:text-accent-primary md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100">
                            {copiedMessageId === message.id ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                          </button>
                          {isMessageInsertable(selectedConversation.messages, messageIndex) && (
                            <>
                              <button type="button" onClick={() => { setEditingMessageId(message.id); setEditingText(message.content); }} aria-label="Edit response" title="Edit response" className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs text-text-secondary hover:bg-accent-secondary"><Pencil size={13} aria-hidden="true" /> Edit</button>
                            <button type="button" onClick={() => handleInsert(message)} disabled={Boolean(message.accepted) || !selectionRef.current} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-accent-primary px-2.5 text-xs font-medium text-text-on-accent hover:bg-accent-primary-hover disabled:cursor-not-allowed disabled:opacity-60">
                              {message.accepted ? <Check size={13} aria-hidden="true" /> : null}
                              {message.accepted ? "Inserted" : "Insert"}
                            </button>
                            </>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )) : (
              <div className="flex h-full min-h-32 items-center justify-center px-4 text-center text-sm leading-6 text-text-secondary">
                Start a conversation. Follow-up prompts stay in this same chat.
              </div>
            )}
            {isGenerating && (
              <div className="flex justify-start" role="status" aria-live="polite">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-border-toolbar bg-editor px-3 py-2.5 text-sm text-text-secondary"><LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> Preparing response…</div>
              </div>
            )}
          </div>

          <form ref={formRef} onSubmit={handleGenerate} className="shrink-0 border-t border-border-toolbar bg-sidebar px-3 py-3">
            <label htmlFor="ai-prompt" className="sr-only">Message Inkflow</label>
            <div className="flex items-end gap-2 rounded-xl border border-border-input bg-editor p-2 focus-within:border-accent-primary">
              <textarea
                id="ai-prompt"
                value={composerValue}
                onChange={(event) => {
                  promptRef.current = event.target.value;
                  setPrompt(event.target.value);
                  interimRef.current = "";
                  setInterimTranscript("");
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  if (hasComposerText && !isGenerating) formRef.current?.requestSubmit();
                }}
                maxLength={4000}
                rows={2}
                placeholder={isListening ? "Listening… speak now" : "Message Inkflow…"}
                className="max-h-32 min-h-10 min-w-0 flex-1 resize-y bg-transparent px-1 py-1.5 text-sm text-text-primary outline-none"
                disabled={isGenerating || !user}
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={isListening ? "Stop speech input" : "Start speech input"}
                aria-pressed={isListening}
                title={isListening ? "Stop speech input" : "Dictate a prompt"}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${isListening ? "bg-status-danger-bg text-status-danger" : "text-text-secondary hover:bg-accent-secondary"}`}
              >
                {isListening ? <AudioLines size={18} className="animate-pulse" aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
              </button>
              <button type="submit" disabled={!hasComposerText || isGenerating || !editor || !user || !hasCreditBalance} aria-label="Send message" title={!hasCreditBalance ? "Checking AI credit balance" : "Send message"} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-primary text-text-on-accent hover:bg-accent-primary-hover disabled:cursor-not-allowed disabled:opacity-50">
                {isGenerating ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <Sparkles size={17} aria-hidden="true" />}
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="text-[10px] leading-4 text-text-muted" role={voiceError ? "alert" : "status"}>{voiceError || (isListening ? "Listening to your speech…" : isGenerating ? generationEstimate : "100 weighted token units = 1 Inkflow credit; output and thinking tokens count 5×.")}</span>
              <span className="shrink-0 text-[10px] text-text-muted">{composerValue.length}/4000</span>
            </div>
            {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
          </form>

          {showHistory && (
            <section className="absolute inset-x-0 -top-13 bottom-0 z-30 flex min-h-0 flex-col bg-sidebar" aria-label="Conversation history">
              <div className="flex shrink-0 items-center justify-between border-b border-border-toolbar px-4 py-3">
                <h3 className="text-sm font-semibold text-text-primary">Conversation history</h3>
                <button type="button" onClick={() => setShowHistory(false)} aria-label="Return to conversation" title="Return to chat" className="flex h-9 w-9 items-center justify-center rounded-md text-text-secondary hover:bg-accent-secondary"><X size={18} aria-hidden="true" /></button>
              </div>
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {history.length === 0 ? (
                  <p className="px-1 py-2 text-sm text-text-secondary">Your conversations will appear here.</p>
                ) : history.map((conversation, index) => {
                  const lastMessage = conversation.messages[conversation.messages.length - 1];
                  const lastUserMessage = [...conversation.messages].reverse().find((message) => message.role === "user");
                  return (
                    <div key={conversation.id} className="flex items-start gap-2 rounded-lg border border-border-toolbar bg-editor p-2 hover:border-accent-primary">
                      <button type="button" onClick={() => handleSelectHistory(conversation)} className="flex min-w-0 flex-1 items-start gap-3 p-1 text-left">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-secondary text-xs font-semibold text-accent-primary">{index + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text-primary">{conversation.title || lastUserMessage?.content || "Conversation"}</span>
                          <span className="mt-1 block truncate text-xs text-text-secondary">{lastMessage?.role === "assistant" ? lastMessage.content : lastUserMessage?.content}</span>
                          <span className="mt-1 block text-[10px] text-text-muted">{conversation.messages.filter((message) => message.role === "user").length} turns · {new Date(conversation.updatedAt).toLocaleString()}</span>
                        </span>
                      </button>
                      <button type="button" onClick={(event) => handleDeleteConversation(event, conversation)} aria-label={`Delete conversation: ${conversation.title || "Conversation"}`} title="Delete conversation" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-status-danger-bg hover:text-status-danger">
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
      {isPurchaseModalOpen && <AiCreditPurchaseModal config={purchaseConfig} onClose={() => setIsPurchaseModalOpen(false)} onProceed={handlePurchaseProceed} />}
    </div>
  );
};

export default AiAssistantPanel;
