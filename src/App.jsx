import { useEffect, useRef } from "react";
import { ThemeProvider } from "./context/ThemeContext";
import { EditorProvider, useEditorContext } from "./context/EditorContext";
import { DialogProvider } from "./context/DialogProvider";
import AppToaster from "./components/UI/AppToaster";
import WelcomePage from "./pages/WelcomePage";
import EditorPage from "./pages/EditorPage";
import AccountDashboard from "./pages/AccountDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import AdminLoginPage from "./pages/AdminLoginPage";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { verifyAiCreditPayment } from "./lib/api";
import toast from "react-hot-toast";
import PwaInstallPrompt from "./components/UI/PwaInstallPrompt";
import PwaUpdatePrompt from "./components/UI/PwaUpdatePrompt";

const pendingPaymentKey = (userId) => `inkflow_pending_ai_purchase:${userId}`;
const pendingPaymentOwnerKey = (reference) => `inkflow_ai_purchase_owner:${reference}`;
const unmatchedPaymentKey = "inkflow_pending_ai_purchase_unmatched";

const clearPaymentCallback = (url) => {
  url.searchParams.delete("payment");
  url.searchParams.delete("reference");
  url.searchParams.delete("trxref");
  const query = url.searchParams.toString();
  window.history.replaceState(window.history.state, "", `${url.pathname}${query ? `?${query}` : ""}${url.hash}`);
};

const clearStoredPaymentReference = (reference) => {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("inkflow_pending_ai_purchase:") && localStorage.getItem(key) === reference) {
      localStorage.removeItem(key);
    }
  }
  if (localStorage.getItem(unmatchedPaymentKey) === reference) localStorage.removeItem(unmatchedPaymentKey);
  localStorage.removeItem(pendingPaymentOwnerKey(reference));
};

const AppContent = () => {
  const { appState } = useEditorContext();
  const { user, updateUser } = useAuth();
  const userId = user?.id;
  const paymentCheckRef = useRef(false);
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";

  useEffect(() => {
    let isCurrent = true;
    let pendingNoticeShown = false;
    const checkPayment = async (showStatus = false) => {
      const url = new URL(window.location.href);
      const callbackReference = url.searchParams.get("reference") || url.searchParams.get("trxref");
      let reference = callbackReference;
      try {
        if (!reference && userId) reference = localStorage.getItem(pendingPaymentKey(userId));
        if (!reference) reference = localStorage.getItem(unmatchedPaymentKey);
      } catch {
        if (!reference) return;
      }
      if (!reference) return;

      const storageKey = userId ? pendingPaymentKey(userId) : null;
      let purchaseOwnerId = null;
      try {
        purchaseOwnerId = localStorage.getItem(pendingPaymentOwnerKey(reference));
        if (purchaseOwnerId && purchaseOwnerId !== userId) {
          localStorage.setItem(pendingPaymentKey(purchaseOwnerId), reference);
          if (storageKey && localStorage.getItem(storageKey) === reference) localStorage.removeItem(storageKey);
          if (localStorage.getItem(unmatchedPaymentKey) === reference) localStorage.removeItem(unmatchedPaymentKey);
          if (callbackReference || url.searchParams.get("payment") === "return") clearPaymentCallback(url);
          if (showStatus) {
            toast(userId
              ? "This checkout belongs to the account that started it. Sign in to that account to confirm the credits."
              : "Payment return saved. Sign in to the account that started checkout to confirm the credits.");
          }
          return;
        }
      } catch {
        purchaseOwnerId = null;
      }
      if (!userId || !storageKey || paymentCheckRef.current) return;

      paymentCheckRef.current = true;
      try {
        const result = await verifyAiCreditPayment(reference);
        if (!isCurrent) return;
        if (result.credited) {
          updateUser({ aiCredits: result.aiCredits });
          toast.success(`${result.creditsAdded.toLocaleString()} Inkflow credits added to your account.`);
          clearStoredPaymentReference(reference);
        } else if (["abandoned", "failed", "reversed", "timeout"].includes(result.status)) {
          clearStoredPaymentReference(reference);
          toast.error(result.status === "abandoned"
            ? "Payment canceled. No credits were added, and the reserved stock has been returned."
            : `Payment ${result.status}. No credits were added, and the reserved stock has been returned.`);
        } else if (showStatus && !pendingNoticeShown) {
          pendingNoticeShown = true;
          toast("Paystack still reports this payment as pending. Credits remain reserved while Inkflow checks the status.");
        }
      } catch (error) {
        if (error.status === 404) {
          localStorage.setItem(unmatchedPaymentKey, reference);
          if (isCurrent && showStatus) toast("This payment reference belongs to a different account. Sign in to the account that started checkout; the reference has been kept.");
        } else if (isCurrent && showStatus) toast.error(error.message || "Could not verify your payment yet.");
      } finally {
        if (isCurrent && (callbackReference || url.searchParams.get("payment") === "return")) {
          clearPaymentCallback(url);
        }
        paymentCheckRef.current = false;
      }
    };

    const handleVisible = () => {
      if (document.visibilityState === "visible") checkPayment();
    };
    checkPayment(true);
    const interval = window.setInterval(() => checkPayment(), 30 * 1000);
    window.addEventListener("focus", handleVisible);
    window.addEventListener("pageshow", handleVisible);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      isCurrent = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleVisible);
      window.removeEventListener("pageshow", handleVisible);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [userId, updateUser]);

  const page = pathname.startsWith("/admin")
    ? (pathname === "/admin/login" ? <AdminLoginPage /> : <AdminRoute user={user} />)
    : (
      <>
        {appState === "welcome" && (user ? <AccountDashboard /> : <WelcomePage />)}
        {(appState === "editing" || appState === "focusMode") && <EditorPage />}
      </>
    );

  return (
    <>
      <AppToaster />
      <div className="pwa-prompts">
        <PwaInstallPrompt />
        <PwaUpdatePrompt />
      </div>
      {page}
    </>
  );
};

const AdminRoute = ({ user }) => {
  useEffect(() => {
    if (user?.role !== "admin") window.location.replace("/admin/login");
  }, [user?.role]);
  return user?.role === "admin" ? <AdminDashboard /> : <main className="flex min-h-screen items-center justify-center bg-app text-sm text-text-secondary">Checking administrator access…</main>;
};

const App = () => {
  return (
    <ThemeProvider>
      <DialogProvider>
        <AuthProvider>
          <EditorProvider>
            <AppContent />
          </EditorProvider>
        </AuthProvider>
      </DialogProvider>
    </ThemeProvider>
  );
};

export default App;
