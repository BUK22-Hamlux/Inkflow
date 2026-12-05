const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const TOKEN_KEY = "inkflow_token";

const request = async (path, { method = "GET", body, authenticated = false, timeoutMs = 15000 } = {}) => {
  let response;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (authenticated) {
      const token = getToken();
      if (!token) throw new Error("Please sign in to access your account documents.");
      headers.Authorization = `Bearer ${token}`;
    }

    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      signal: controller.signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Please sign in")) {
      throw error;
    }
    if (error.name === "AbortError") throw new Error("The request took too long. Please try again.");
    throw new Error("Cannot reach Inkflow. Check that the backend is running.");
  } finally {
    window.clearTimeout(timeout);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "The request could not be completed.");
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
};

export const register = (credentials) =>
  request("/auth/register", { method: "POST", body: credentials });
export const login = (credentials) =>
  request("/auth/login", { method: "POST", body: credentials });

export const generateAiDraft = (prompt, messages) =>
  request("/ai/generate", {
    method: "POST",
    body: { prompt, messages },
    authenticated: true,
    timeoutMs: 65000,
  });

export const estimateAiUsage = (prompt, messages) =>
  request("/ai/estimate", {
    method: "POST",
    body: { prompt, messages },
    authenticated: true,
    timeoutMs: 15000,
  });

export const initializeAiCreditPurchase = (credits, expectedPricePerCreditKobo, expectedUserId) =>
  request("/payments/initialize", {
    method: "POST",
    body: { credits, expectedPricePerCreditKobo, expectedUserId },
    authenticated: true,
  });

export const verifyAiCreditPayment = (reference) =>
  request(`/payments/verify/${encodeURIComponent(reference)}`, { authenticated: true });

export const getAiCreditBalance = async () => {
  const data = await request("/payments/balance", { authenticated: true });
  return data.aiCredits;
};

export const getAiCreditConfig = () => request("/payments/config", { authenticated: true });

export const adminLogin = (credentials) =>
  request("/admin/auth/login", { method: "POST", body: credentials });

export const getAdminOverview = () => request("/admin/overview", { authenticated: true });
export const getAdminAiUsage = (days = 30) => request(`/admin/ai-usage?days=${days}`, { authenticated: true });
export const listAdminUsers = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return request(`/admin/users${query ? `?${query}` : ""}`, { authenticated: true });
};
export const updateAdminCreditSettings = (settings) =>
  request("/admin/settings/credits", { method: "PUT", body: settings, authenticated: true });
export const restockAdminCredits = (data) =>
  request("/admin/inventory/restock", { method: "POST", body: data, authenticated: true });
export const grantAdminCredits = (userId, data) =>
  request(`/admin/users/${encodeURIComponent(userId)}/grant-credits`, { method: "POST", body: data, authenticated: true });
export const setAdminUserDisabled = (userId, disabled) =>
  request(`/admin/users/${encodeURIComponent(userId)}/status`, { method: "PATCH", body: { disabled }, authenticated: true });
export const listAdminPurchases = () => request("/admin/purchases", { authenticated: true });
export const listAdminAuditEntries = () => request("/admin/audit", { authenticated: true });

export const listAccountDocuments = async () => {
  const data = await request("/documents", { authenticated: true });
  return data.documents;
};

export const createAccountDocument = async (document) => {
  const data = await request("/documents", {
    method: "POST",
    body: document,
    authenticated: true,
  });
  return data.document;
};

export const getAccountDocument = async (id) => {
  const data = await request(`/documents/${encodeURIComponent(id)}`, {
    authenticated: true,
  });
  return data.document;
};

export const saveAccountDocument = async (id, document) => {
  const data = await request(`/documents/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: document,
    authenticated: true,
  });
  return data.document;
};

export const syncAccountDocument = async (document) => {
  const data = await request("/documents/sync", {
    method: "POST",
    body: document,
    authenticated: true,
  });
  return data.document;
};

export const deleteAccountDocument = (id, options = {}) =>
  request(`/documents/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: options,
    authenticated: true,
  });

export const saveToken = (token) => localStorage.setItem(TOKEN_KEY, token);
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const removeToken = () => localStorage.removeItem(TOKEN_KEY);
