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

const pendingPaymentKey = (userId) => `inkflow_pending_ai_purchase:${userId}`;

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
      if (!userId || paymentCheckRef.current) return;
      const url = new URL(window.location.href);
      const callbackReference = url.searchParams.get("reference") || url.searchParams.get("trxref");
      let reference = callbackReference;
      const storageKey = pendingPaymentKey(userId);
      try {
        if (reference) localStorage.setItem(storageKey, reference);
        else reference = localStorage.getItem(storageKey);
      } catch {
        reference = callbackReference;
      }
      if (!reference) return;

      paymentCheckRef.current = true;
      try {
        const result = await verifyAiCreditPayment(reference);
        if (!isCurrent) return;
        if (result.credited) {
          updateUser({ aiCredits: result.aiCredits });
          toast.success(`${result.creditsAdded.toLocaleString()} AI credits added to your account.`);
          localStorage.removeItem(storageKey);
        } else if (["abandoned", "failed", "reversed", "timeout"].includes(result.status)) {
          localStorage.removeItem(storageKey);
          toast.error(result.status === "abandoned"
            ? "Payment canceled. No credits were added, and the reserved stock has been returned."
            : `Payment ${result.status}. No credits were added, and the reserved stock has been returned.`);
        } else if (showStatus && !pendingNoticeShown) {
          pendingNoticeShown = true;
          toast("Paystack still reports this payment as pending. Credits remain reserved while Inkflow checks the status.");
        }
      } catch (error) {
        if (isCurrent && showStatus) toast.error(error.message || "Could not verify your payment yet.");
      } finally {
        if (isCurrent && (callbackReference || url.searchParams.get("payment") === "return")) {
          url.searchParams.delete("payment");
          url.searchParams.delete("reference");
          url.searchParams.delete("trxref");
          const query = url.searchParams.toString();
          window.history.replaceState(window.history.state, "", `${url.pathname}${query ? `?${query}` : ""}${url.hash}`);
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

  if (pathname.startsWith("/admin")) {
    return (
      <>
        <AppToaster />
        {pathname === "/admin/login" ? <AdminLoginPage /> : <AdminRoute user={user} />}
      </>
    );
  }

  return (
    <>
      <AppToaster />
      {appState === "welcome" && (user ? <AccountDashboard /> : <WelcomePage />)}
      {(appState === "editing" || appState === "focusMode") && <EditorPage />}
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
