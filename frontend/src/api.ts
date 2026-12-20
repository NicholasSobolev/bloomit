import axios from "axios";

const configuredUrl = import.meta.env.VITE_API_BASE_URL?.trim();
export const clientId = import.meta.env.VITE_GITHUB_CLIENT_ID?.trim();

function resolveApiUrl() {
  if (!configuredUrl) return;
  try {
    const url = new URL(configuredUrl, window.location.origin);
    if (!["http:", "https:"].includes(url.protocol)) return;
    // localhost and 127.0.0.1 are different sites for SameSite cookies.
    if (url.hostname === "127.0.0.1" && window.location.hostname === "localhost") {
      url.hostname = "localhost";
    }
    return url.href;
  } catch {
    return;
  }
}

export const apiBaseUrl = resolveApiUrl();
export const loginConfigError = !apiBaseUrl
  ? "Set VITE_API_BASE_URL in frontend/.env and restart Vite or rebuild."
  : !clientId
    ? "Set VITE_GITHUB_CLIENT_ID in frontend/.env and restart Vite or rebuild."
    : "";

export const api = axios.create({ baseURL: apiBaseUrl, withCredentials: true });
