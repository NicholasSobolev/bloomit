import { useState, useEffect, useRef } from "react";
import axios from "axios";
import { toaster } from "@/components/ui/toaster";

export const useGitHubAuth = () => {
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [email, setEmail] = useState("");
  const [isInitializing, setIsInitializing] = useState(true);
  const processedCodeRef = useRef(false);
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;

  useEffect(() => {
    const stored = localStorage.getItem("token");
    if (stored && stored.startsWith("gho_")) {
      setToken(stored);
    } else {
      localStorage.removeItem("token");
    }
    setIsInitializing(false);
  }, []);

  const login = () => {
    const clientId = import.meta.env.VITE_GITHUB_CLIENT_ID;
    window.location.href = `https://github.com/login/oauth/authorize?client_id=${clientId}&scope=repo`;
  };

  // exchange code for token and fetch user data
  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const urlParams = currentUrl.searchParams;
    const code = urlParams.get("code");
    if (urlParams.has("code") || urlParams.get("iss") === "https://github.com/login/oauth") {
      urlParams.delete("code");
      urlParams.delete("state");
      urlParams.delete("iss");
      window.history.replaceState(window.history.state, "", currentUrl);
    }

    const stored = localStorage.getItem("token");
    if (!code || stored?.startsWith("gho_") || processedCodeRef.current) return;
    processedCodeRef.current = true;

    const getToken = async () => {
      setIsInitializing(true);
      try {
        const res = await axios.post(`${apiBaseUrl}/auth`, { code });
        const newToken = res.data.access_token;
        if (!newToken) {
          throw new Error("No access token received!");
        }
        setToken(newToken);
        localStorage.setItem("token", newToken);
        try {
          const userRes = await axios.get("https://api.github.com/user", {
            headers: { Authorization: `Bearer ${newToken}` },
          });
          setUsername(userRes.data.login);
          setAvatarUrl(userRes.data.avatar_url);
          setEmail(userRes.data.email || userRes.data.company || "");
        } catch (err) {
          if (axios.isAxiosError(err) && err.response?.status === 401) {
            console.warn("Token expired, logging out");
            setToken(null);
            localStorage.removeItem("token");
          } else {
            toaster.create({
              title: "Error",
              description: "Failed to fetch user data.",
              type: "error",
            });
          }
        }
      } catch {
        toaster.create({
          title: "Login error",
          description: "Failed to authenticate with GitHub. Please try again.",
          type: "error",
        });
      } finally {
        setIsInitializing(false);
      }
    };
    getToken();
  }, [apiBaseUrl]);

  // load user data if token exists but no code (e.g., refresh)
  useEffect(() => {
    if (token && !isInitializing && !username) {
      const loadUserData = async () => {
        setIsInitializing(true);
        try {
          const userRes = await axios.get("https://api.github.com/user", {
            headers: { Authorization: `Bearer ${token}` },
          });
          setUsername(userRes.data.login);
          setAvatarUrl(userRes.data.avatar_url);
          setEmail(userRes.data.email || userRes.data.company || "");
        } catch (err) {
          if (axios.isAxiosError(err) && err.response?.status === 401) {
            console.warn("Token expired, logging out");
            setToken(null);
            localStorage.removeItem("token");
          } else {
            toaster.create({
              title: "Error",
              description: "Failed to load user data.",
              type: "error",
            });
          }
        } finally {
          setIsInitializing(false);
        }
      };
      loadUserData();
    }
  }, [token, isInitializing, username]);

  const logout = () => {
    setToken(null);
    localStorage.removeItem("token");
    setUsername("");
    setAvatarUrl("");
    setEmail("");
    toaster.create({
      title: "Logout successful",
      description: "You successfully logged out.",
      type: "success",
    });
  };

  return {
    token,
    username,
    avatarUrl,
    email,
    isInitializing,
    login,
    logout,
  };
};
