import { createElement, useCallback, useEffect, useState } from "react";
import { Activity, Coins, CreditCard, LogOut, PackagePlus, Search, ShieldCheck, Users } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "../context/AuthContext";
import useDialog from "../hooks/useDialog";
import {
  getAdminOverview,
  getAdminAiUsage,
  grantAdminCredits,
  listAdminAuditEntries,
  listAdminPurchases,
  listAdminUsers,
  restockAdminCredits,
  setAdminUserDisabled,
  updateAdminCreditSettings,
} from "../lib/api";

const tabs = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "users", label: "Users", icon: Users },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "activity", label: "Admin activity", icon: ShieldCheck },
];

const formatNaira = (kobo) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 2,
}).format(kobo / 100);

const formatDate = (value) => new Intl.DateTimeFormat("en-NG", {
  dateStyle: "medium",
  timeStyle: "short",
}).format(new Date(value));

const AdminDashboard = () => {
  const { user, endSession } = useAuth();
  const { prompt, confirm } = useDialog();
  const [activeTab, setActiveTab] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [aiUsage, setAiUsage] = useState(null);
  const [usageDays, setUsageDays] = useState(30);
  const [users, setUsers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [auditEntries, setAuditEntries] = useState([]);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalUsers, setTotalUsers] = useState(0);
  const [settingsForm, setSettingsForm] = useState(null);
  const [restockForm, setRestockForm] = useState({ credits: "", reason: "" });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const pageSize = 25;

  const refreshOverview = useCallback(async () => {
    const result = await getAdminOverview();
    setOverview(result);
    setSettingsForm({
      priceNaira: (result.settings.pricePerCreditKobo / 100).toFixed(2),
      minimumCredits: String(result.settings.minimumCredits),
      maximumCredits: String(result.settings.maximumCredits),
    });
  }, []);

  const refreshUsers = useCallback(async () => {
    const result = await listAdminUsers({ page: String(page), limit: String(pageSize), search });
    setUsers(result.users);
    setTotalUsers(result.total);
  }, [page, search]);

  const loadTab = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const requests = [refreshOverview()];
      if (activeTab === "overview") {
        requests.push(getAdminAiUsage(usageDays).then(setAiUsage));
      }
      if (activeTab === "users") requests.push(refreshUsers());
      if (activeTab === "payments") {
        requests.push(listAdminPurchases().then((result) => setPurchases(result.purchases)));
      }
      if (activeTab === "activity") {
        requests.push(listAdminAuditEntries().then((result) => setAuditEntries(result.entries)));
      }
      await Promise.all(requests);
    } catch (loadError) {
      setError(loadError.message || "Could not load the admin dashboard.");
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, refreshOverview, refreshUsers, usageDays]);

  useEffect(() => { loadTab(); }, [loadTab]);

  const handleSettingsSave = async (event) => {
    event.preventDefault();
    if (!settingsForm) return;
    setIsSaving(true);
    try {
      await updateAdminCreditSettings({
        pricePerCreditKobo: Math.round(Number(settingsForm.priceNaira) * 100),
        minimumCredits: Number(settingsForm.minimumCredits),
        maximumCredits: Number(settingsForm.maximumCredits),
      });
      toast.success("AI credit settings updated.");
      await refreshOverview();
    } catch (saveError) {
      toast.error(saveError.message || "Could not update credit settings.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestock = async (event) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      await restockAdminCredits({ credits: Number(restockForm.credits), reason: restockForm.reason });
      setRestockForm({ credits: "", reason: "" });
      toast.success("Credits added to the platform reserve.");
      await loadTab();
    } catch (restockError) {
      toast.error(restockError.message || "Could not add credits to the reserve.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleGrant = async (targetUser) => {
    const values = await prompt({
      title: "Grant Inkflow credits",
      description: `Credits will move from the platform reserve to ${targetUser.email}. This action is recorded in the admin ledger.`,
      confirmLabel: "Grant credits",
      fields: [
        { name: "credits", label: "Inkflow credits", type: "number", placeholder: "Whole number" },
        { name: "reason", label: "Reason", type: "textarea", placeholder: "Add an audit reason", rows: 3 },
      ],
    });
    if (!values) return;
    setIsSaving(true);
    try {
      await grantAdminCredits(targetUser.id, { credits: Number(values.credits), reason: values.reason });
      toast.success("Credits granted from the platform reserve.");
      await loadTab();
    } catch (grantError) {
      toast.error(grantError.message || "Could not grant credits.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAccountStatus = async (targetUser) => {
    const isDeactivation = !targetUser.disabledAt;
    const approved = await confirm({
      title: isDeactivation ? "Deactivate this account?" : "Reactivate this account?",
      description: isDeactivation
        ? `${targetUser.email} will no longer be able to sign in. Documents and payment history will be retained.`
        : `${targetUser.email} will be allowed to sign in again.`,
      confirmLabel: isDeactivation ? "Deactivate" : "Reactivate",
      variant: isDeactivation ? "danger" : "default",
    });
    if (!approved) return;
    setIsSaving(true);
    try {
      await setAdminUserDisabled(targetUser.id, isDeactivation);
      toast.success(isDeactivation ? "Account deactivated." : "Account reactivated.");
      await refreshUsers();
      await refreshOverview();
    } catch (statusError) {
      toast.error(statusError.message || "Could not update account status.");
    } finally {
      setIsSaving(false);
    }
  };

  const logout = () => {
    endSession();
    window.location.replace("/admin/login");
  };

  return (
    <main className="min-h-screen bg-app text-text-primary">
      <header className="sticky top-0 z-20 border-b border-border-toolbar bg-toolbar">
        <div className="mx-auto flex min-h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck size={19} className="shrink-0 text-accent-primary" aria-hidden="true" />
            <span className="truncate text-sm font-semibold">Inkflow Admin</span>
            <span className="hidden text-xs text-text-muted sm:inline">/{activeTab}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden max-w-52 truncate text-xs text-text-secondary sm:inline">{user?.email}</span>
            <button type="button" onClick={logout} className="inline-flex h-9 items-center gap-2 rounded-md border border-border-input px-3 text-xs font-medium text-text-secondary hover:bg-accent-secondary">
              <LogOut size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7">
        <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-border-toolbar" aria-label="Admin sections">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setActiveTab(id)} aria-current={activeTab === id ? "page" : undefined} className={`inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-xs font-medium ${activeTab === id ? "border-accent-primary text-accent-primary" : "border-transparent text-text-secondary hover:text-text-primary"}`}>
              {createElement(Icon, { size: 15, "aria-hidden": true })}{label}
            </button>
          ))}
        </nav>

        {error && <p role="alert" className="mb-4 rounded-md border border-status-danger bg-status-danger-bg px-3 py-2 text-sm text-status-danger">{error}</p>}
        {isLoading && !overview ? <p className="py-10 text-center text-sm text-text-secondary">Loading admin data…</p> : (
          <>
            {activeTab === "overview" && overview && settingsForm && (
              <>
                <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Account metrics">
                  {[
                    ["Registered users", overview.users.total.toLocaleString(), Users],
                    ["User Inkflow credits", overview.users.creditsHeld.toLocaleString(), Coins],
                    ["Reserve available", overview.inventory.availableCredits.toLocaleString(), PackagePlus],
                    ["Reserve reserved", overview.inventory.reservedCredits.toLocaleString(), CreditCard],
                  ].map(([label, value, Icon]) => (
                    <div key={label} className="border-b border-border-toolbar bg-modal px-4 py-4 sm:rounded-md sm:border">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-text-secondary">{label}</span>
                        {createElement(Icon, { size: 16, className: "text-text-muted", "aria-hidden": true })}
                      </div>
                      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
                    </div>
                  ))}
                </section>

                <section className="mt-7 border-t border-border-toolbar pt-4" aria-labelledby="ai-usage-heading">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 id="ai-usage-heading" className="text-sm font-semibold">AI usage and provider cost</h2>
                      <p className="mt-1 text-xs text-text-secondary">Final token counts from completed Gemini generations.</p>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-text-secondary">
                      Period
                      <select value={usageDays} onChange={(event) => setUsageDays(Number(event.target.value))} className="h-9 rounded-md border border-border-input bg-editor px-2 text-text-primary">
                        <option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
                      </select>
                    </label>
                  </div>
                  {aiUsage && (
                    <>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {[
                          ["Generations", aiUsage.totals.generations.toLocaleString()],
                          ["Credits consumed", aiUsage.totals.creditsUsed.toLocaleString()],
                          ["Estimated provider cost", formatNaira(aiUsage.totals.providerCostKobo)],
                          ["Input / output tokens", `${(aiUsage.totals.inputTokens + aiUsage.totals.toolUseTokens).toLocaleString()} / ${(aiUsage.totals.outputTokens + aiUsage.totals.thinkingTokens).toLocaleString()}`],
                        ].map(([label, value]) => <div key={label} className="border-b border-border-toolbar px-3 py-3 sm:rounded-md sm:border sm:bg-modal"><p className="text-xs text-text-secondary">{label}</p><p className="mt-1 text-base font-semibold tabular-nums">{value}</p></div>)}
                      </div>
                      <div className="mt-4 flex h-28 items-end gap-1 border-b border-border-toolbar px-1" role="img" aria-label={`Daily consumed Inkflow credits over the last ${aiUsage.days} days`}>
                        {aiUsage.daily.map((day) => {
                          const max = Math.max(1, ...aiUsage.daily.map((entry) => entry.creditsUsed));
                          const height = day.creditsUsed ? Math.max(4, (day.creditsUsed / max) * 100) : 0;
                          return <div key={day.day} className="group relative flex h-full min-w-0 flex-1 items-end" title={`${day.day}: ${day.creditsUsed} credits, ${formatNaira(day.providerCostKobo)}`}>
                            <div className="w-full rounded-t-sm bg-accent-primary/80" style={{ height: `${height}%` }} />
                          </div>;
                        })}
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[640px] text-left text-xs">
                          <thead className="border-b border-border-toolbar text-text-secondary"><tr><th className="py-2 pr-3 font-medium">Time</th><th className="py-2 pr-3 font-medium">Account</th><th className="py-2 pr-3 font-medium">Input / output + thinking</th><th className="py-2 pr-3 font-medium">Credits</th><th className="py-2 font-medium">Provider cost</th></tr></thead>
                          <tbody>{aiUsage.recent.map((entry) => <tr key={entry.id} className="border-b border-border-toolbar/60"><td className="py-2 pr-3 text-text-secondary">{formatDate(entry.createdAt)}</td><td className="py-2 pr-3">{entry.user.email}</td><td className="py-2 pr-3 tabular-nums">{(entry.inputTokens + entry.toolUseTokens).toLocaleString()} / {(entry.outputTokens + entry.thinkingTokens).toLocaleString()}</td><td className="py-2 pr-3 tabular-nums">{entry.creditsUsed.toLocaleString()}</td><td className="py-2">{formatNaira(entry.providerCostKobo)}</td></tr>)}{!aiUsage.recent.length && <tr><td colSpan="5" className="py-6 text-center text-text-secondary">No completed AI generations in this period.</td></tr>}</tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>

                <section className="mt-7 grid gap-7 xl:grid-cols-2">
                  <form onSubmit={handleSettingsSave} className="space-y-4 border-t border-border-toolbar pt-4">
                    <div>
                      <h2 className="text-sm font-semibold">Inkflow credit pricing and limits</h2>
                      <p className="mt-1 text-xs text-text-secondary">Changes apply to new checkouts. Existing pending purchases keep their original price.</p>
                      {overview.settings.billingVersion < 2 && <p className="mt-1 text-xs text-status-danger">The token-credit conversion has not been run. Pricing changes and AI generation remain paused until it is complete.</p>}
                      <p className="mt-1 text-xs text-text-secondary">USD/NGN reference: ₦{overview.settings.fxNgnPerUsd?.toLocaleString("en-NG")} per USD · {overview.settings.fxRateSource}</p>
                      {Number.isInteger(overview.settings.recommendedPricePerCreditKobo) && <p className="mt-1 text-xs text-text-secondary">Suggested minimum for the configured margin: ₦{(overview.settings.recommendedPricePerCreditKobo / 100).toFixed(2)} per credit.</p>}
                    </div>
                    <label className="block text-xs font-medium text-text-secondary">
                      Price per Inkflow credit (NGN)
                      <input type="number" min="0.01" step="0.01" required value={settingsForm.priceNaira} onChange={(event) => setSettingsForm({ ...settingsForm, priceNaira: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" />
                    </label>
                    <button type="button" onClick={() => setSettingsForm({ ...settingsForm, priceNaira: (overview.settings.recommendedPricePerCreditKobo / 100).toFixed(2) })} disabled={!Number.isInteger(overview.settings.recommendedPricePerCreditKobo)} className="min-h-8 rounded-md border border-border-input px-3 text-xs text-text-primary hover:bg-accent-secondary disabled:opacity-50">Use suggested price</button>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block text-xs font-medium text-text-secondary">Minimum purchase<input type="number" min="1" step="1" required value={settingsForm.minimumCredits} onChange={(event) => setSettingsForm({ ...settingsForm, minimumCredits: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" /></label>
                      <label className="block text-xs font-medium text-text-secondary">Maximum purchase<input type="number" min="1" step="1" required value={settingsForm.maximumCredits} onChange={(event) => setSettingsForm({ ...settingsForm, maximumCredits: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" /></label>
                    </div>
                    <button type="submit" disabled={isSaving || overview.settings.billingVersion < 2} className="min-h-9 rounded-md bg-accent-primary px-4 text-xs font-semibold text-text-on-accent hover:bg-accent-primary-hover disabled:opacity-50">Save pricing</button>
                  </form>

                  <form onSubmit={handleRestock} className="space-y-4 border-t border-border-toolbar pt-4">
                    <div>
                      <h2 className="text-sm font-semibold">Restock platform reserve</h2>
                      <p className="mt-1 text-xs text-text-secondary">Record Inkflow credits acquired for resale. This increases the internal reserve and is audit logged.</p>
                    </div>
                    <label className="block text-xs font-medium text-text-secondary">Inkflow credits to add<input type="number" min="1" max="10000000" step="1" required value={restockForm.credits} onChange={(event) => setRestockForm({ ...restockForm, credits: event.target.value })} className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" /></label>
                    <label className="block text-xs font-medium text-text-secondary">Restock note / reference<input type="text" maxLength="300" required value={restockForm.reason} onChange={(event) => setRestockForm({ ...restockForm, reason: event.target.value })} placeholder="Provider invoice or internal reference" className="mt-1.5 h-10 w-full rounded-md border border-border-input bg-editor px-3 text-sm text-text-primary outline-none focus:border-accent-primary" /></label>
                    <button type="submit" disabled={isSaving} className="min-h-9 rounded-md border border-border-input px-4 text-xs font-semibold text-text-primary hover:bg-accent-secondary disabled:opacity-50">Add to reserve</button>
                  </form>
                </section>

                <section className="mt-7 grid gap-3 border-t border-border-toolbar pt-4 sm:grid-cols-3">
                  <div><p className="text-xs text-text-secondary">Verified Paystack payments</p><p className="mt-1 text-lg font-semibold">{overview.payments.successfulCount.toLocaleString()}</p></div>
                  <div><p className="text-xs text-text-secondary">Verified payment volume</p><p className="mt-1 text-lg font-semibold">{formatNaira(overview.payments.verifiedAmountKobo)}</p></div>
                  <div><p className="text-xs text-text-secondary">Pending checkouts</p><p className="mt-1 text-lg font-semibold">{overview.payments.pendingCount.toLocaleString()}</p></div>
                </section>
              </>
            )}

            {activeTab === "users" && (
              <section>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div><h1 className="text-base font-semibold">Users</h1><p className="mt-1 text-xs text-text-secondary">{totalUsers.toLocaleString()} accounts</p></div>
                  <form onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchText.trim()); }} className="flex w-full max-w-sm gap-2">
                    <label htmlFor="admin-user-search" className="sr-only">Search users</label>
                    <input id="admin-user-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search name or email" className="h-9 min-w-0 flex-1 rounded-md border border-border-input bg-editor px-3 text-xs text-text-primary outline-none focus:border-accent-primary" />
                    <button type="submit" aria-label="Search users" className="flex h-9 w-9 items-center justify-center rounded-md border border-border-input text-text-secondary hover:bg-accent-secondary"><Search size={16} aria-hidden="true" /></button>
                  </form>
                </div>
                <div className="overflow-x-auto rounded-md border border-border-toolbar bg-modal">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="border-b border-border-toolbar bg-accent-secondary/40 text-text-secondary"><tr><th className="px-3 py-3 font-medium">User</th><th className="px-3 py-3 font-medium">Inkflow credits</th><th className="px-3 py-3 font-medium">Joined</th><th className="px-3 py-3 font-medium">Status</th><th className="px-3 py-3 text-right font-medium">Actions</th></tr></thead>
                    <tbody>
                      {users.map((account) => (
                        <tr key={account.id} className="border-b border-border-toolbar last:border-b-0">
                          <td className="px-3 py-3"><span className="block font-medium text-text-primary">{account.name || "Unnamed"}</span><span className="mt-0.5 block text-text-secondary">{account.email}</span></td>
                          <td className="px-3 py-3 tabular-nums">{account.aiCredits.toLocaleString()}</td>
                          <td className="px-3 py-3 text-text-secondary">{formatDate(account.createdAt)}</td>
                          <td className="px-3 py-3"><span className={account.disabledAt ? "text-status-danger" : "text-status-success"}>{account.disabledAt ? "Deactivated" : "Active"}</span></td>
                          <td className="px-3 py-3"><div className="flex justify-end gap-2"><button type="button" onClick={() => handleGrant(account)} disabled={isSaving || Boolean(account.disabledAt)} className="min-h-8 rounded-md border border-border-input px-2.5 text-xs text-text-primary hover:bg-accent-secondary disabled:opacity-50">Grant credits</button><button type="button" onClick={() => handleAccountStatus(account)} disabled={isSaving} className={`min-h-8 rounded-md px-2.5 text-xs ${account.disabledAt ? "border border-border-input text-text-primary hover:bg-accent-secondary" : "bg-status-danger-bg text-status-danger hover:opacity-80"}`}>{account.disabledAt ? "Reactivate" : "Deactivate"}</button></div></td>
                        </tr>
                      ))}
                      {!users.length && <tr><td colSpan="5" className="px-3 py-8 text-center text-text-secondary">No matching users.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-text-secondary">
                  <span>Page {page} of {Math.max(1, Math.ceil(totalUsers / pageSize))}</span>
                  <div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="min-h-8 rounded-md border border-border-input px-3 disabled:opacity-40">Previous</button><button type="button" disabled={page * pageSize >= totalUsers} onClick={() => setPage((current) => current + 1)} className="min-h-8 rounded-md border border-border-input px-3 disabled:opacity-40">Next</button></div>
                </div>
              </section>
            )}

            {activeTab === "payments" && (
              <section>
                <h1 className="mb-4 text-base font-semibold">Credit purchases</h1>
                <p className="mb-3 text-xs text-text-secondary">Pending payments keep credits reserved until Paystack confirms success or a final canceled/failed status.</p>
                <div className="overflow-x-auto rounded-md border border-border-toolbar bg-modal">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="border-b border-border-toolbar bg-accent-secondary/40 text-text-secondary"><tr><th className="px-3 py-3 font-medium">Account</th><th className="px-3 py-3 font-medium">Credits</th><th className="px-3 py-3 font-medium">Amount</th><th className="px-3 py-3 font-medium">Reference</th><th className="px-3 py-3 font-medium">Status</th><th className="px-3 py-3 font-medium">Created</th></tr></thead>
                    <tbody>{purchases.map((purchase) => <tr key={purchase.reference} className="border-b border-border-toolbar last:border-0"><td className="px-3 py-3">{purchase.user.email}</td><td className="px-3 py-3 tabular-nums">{purchase.credits.toLocaleString()}</td><td className="px-3 py-3">{formatNaira(purchase.amountKobo)}</td><td className="max-w-52 truncate px-3 py-3 font-mono text-[10px]">{purchase.reference}</td><td className="px-3 py-3">{purchase.status === "pending" ? "Pending · reserve held" : purchase.status === "abandoned" ? "Canceled · reserve returned" : purchase.status}</td><td className="px-3 py-3 text-text-secondary">{formatDate(purchase.createdAt)}</td></tr>)}{!purchases.length && <tr><td colSpan="6" className="px-3 py-8 text-center text-text-secondary">No purchases yet.</td></tr>}</tbody>
                  </table>
                </div>
              </section>
            )}

            {activeTab === "activity" && (
              <section>
                <h1 className="mb-4 text-base font-semibold">Admin activity</h1>
                <div className="divide-y divide-border-toolbar border-y border-border-toolbar">
                  {auditEntries.map((entry) => <article key={entry.id} className="py-3"><p className="text-sm text-text-primary">{entry.summary}</p><p className="mt-1 text-xs text-text-muted">{entry.action} · {formatDate(entry.createdAt)}</p></article>)}
                  {!auditEntries.length && <p className="py-8 text-center text-sm text-text-secondary">No administrative actions recorded yet.</p>}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
};

export default AdminDashboard;
