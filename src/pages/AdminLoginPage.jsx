import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { adminLogin } from "../lib/api";

const AdminLoginPage = () => {
  const { user, startSession } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (user?.role === "admin") window.location.replace("/admin");
  }, [user?.role]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const session = await adminLogin({ email, password });
      startSession(session);
      window.location.assign("/admin");
    } catch (loginError) {
      setError(loginError.message || "Administrator sign-in failed.");
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-app px-4 py-8">
      <section className="w-full max-w-sm rounded-lg border border-border-toolbar bg-modal p-6 shadow-modal">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-md bg-accent-secondary text-accent-primary">
            <ShieldCheck size={21} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-text-primary">Inkflow administration</h1>
            <p className="mt-0.5 text-xs text-text-secondary">Administrator sign in</p>
          </div>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-sm font-medium text-text-secondary">
            Email
            <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" />
          </label>
          <label className="block text-sm font-medium text-text-secondary">
            Password
            <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" />
          </label>
          {error && <p role="alert" className="text-sm text-status-danger">{error}</p>}
          <button type="submit" disabled={isSubmitting} className="h-10 w-full rounded-md bg-accent-primary px-4 text-sm font-semibold text-text-on-accent hover:bg-accent-primary-hover disabled:opacity-50">
            {isSubmitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
};

export default AdminLoginPage;
