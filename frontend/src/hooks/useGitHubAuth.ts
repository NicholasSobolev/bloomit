import { useState, useEffect, useRef } from "react";
import axios from "axios";
import { toaster } from "@/components/ui/toast";
import { api, clientId, loginConfigError } from "../api";

const stateKey = "bloomit:oauth-state";

interface GitHubUser {
  login: string;
  avatar_url: string;
  can_read_contributions: boolean;
}

export const useGitHubAuth = () => {
  const [user, setUser] = useState<GitHubUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const initialized = useRef(false);
  const [loginError, setLoginError] = useState("");

  // The callback can fail before the toast provider has mounted.
  useEffect(() => {
    if (loginError && !isInitializing) {
      toaster.create({ title: "Login error", description: loginError, type: "error" });
      setLoginError("");
    }
  }, [loginError, isInitializing]);

  const login = async () => {
    if (loginConfigError) {
      setLoginError(loginConfigError);
      return;
    }
    try {
      const { data } = await api.get<{ redirect_uri: string }>("/auth/config", { timeout: 10000 });
      if (new URL(data.redirect_uri).origin !== window.location.origin) {
        setLoginError("Open Bloomit at its configured GitHub callback origin before signing in.");
        return;
      }
      const state = crypto.randomUUID();
      sessionStorage.setItem(stateKey, state);
      const params = new URLSearchParams({
        client_id: clientId,
        scope: "read:user",
        redirect_uri: data.redirect_uri,
        state,
      });
      window.location.assign(`https://github.com/login/oauth/authorize?${params}`);
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        setLoginError("The API is missing /auth/config. Restart the Bloomit backend and try again.");
        return;
      }
      setLoginError("Unable to start GitHub login. Check the API connection and try again.");
    }
  };

  useEffect(() => {
    // React Strict Mode can run this effect twice. Consume the callback only once.
    if (initialized.current) return;
    initialized.current = true;

    async function initialize() {
      const url = new URL(window.location.href);
      const params = url.searchParams;
      const code = params.get("code");
      const callback = params.has("code") || params.has("error") || params.get("iss") === "https://github.com/login/oauth";
      if (callback) {
        const expected = sessionStorage.getItem(stateKey);
        const valid = !!expected && params.getAll("state").length === 1 && params.get("state") === expected;
        sessionStorage.removeItem(stateKey);
        const denied = params.has("error");
        for (const key of ["code", "state", "iss", "error", "error_description", "error_uri"]) {
          params.delete(key);
        }
        window.history.replaceState(window.history.state, "", url);
        if (!valid) {
          setLoginError("GitHub login could not be verified. Please sign in again.");
          return;
        }
        if (denied || !code) {
          setLoginError("GitHub authorization was not completed. Please try again.");
          return;
        }
      }

      if (loginConfigError) {
        if (callback) setLoginError(loginConfigError);
        return;
      }
      if (code) {
        await api.post("/auth", { code }, { timeout: 15000 });
      } else if (sessionStorage.getItem("guest") === "true") {
        return;
      }

      const { data, status } = await api.get<GitHubUser>("/auth/user", { timeout: 15000 });
      if (status === 204) {
        if (code) setLoginError("The login cookie was blocked. Check your browser and API settings.");
        return;
      }
      setUser(data);
    }

    // Discard tokens left behind by earlier versions. Never send them back.
    localStorage.removeItem("token");
    initialize().catch(() => {
      setLoginError("Failed to authenticate with GitHub. Please try again.");
    }).finally(() => setIsInitializing(false));
  }, []);

  const logout = async () => {
    try {
      await api.post("/logout", null, { timeout: 15000 });
      setUser(null);
      toaster.create({ title: "Logout successful", type: "success" });
    } catch (error) {
      if (axios.isAxiosError(error) && [502, 503].includes(error.response?.status ?? 0)) {
        setUser(null);
        toaster.create({
          title: "Signed out locally",
          description: "Could not confirm token revocation. You can revoke Bloomit in GitHub settings.",
          type: "warning",
        });
      } else {
        setLoginError("Could not sign out. Check your API connection and try again.");
      }
    }
  };

  return {
    needsReconnect: !!user && !user.can_read_contributions,
    username: user?.login ?? "",
    avatarUrl: user?.avatar_url ?? "",
    isInitializing,
    login,
    logout,
  };
};
