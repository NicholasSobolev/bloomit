import { useState, useEffect } from "react";
import { api } from "../api";
import { toaster } from "@/components/ui/toaster";

export interface CommitDay {
  date: string;
  count: number;
  message: string;
  url: string;
  commits: {
    message: string;
    url: string;
    repository: string;
    timestamp?: string;
  }[];
}

interface CommitData {
  today: string;
  commit_days: CommitDay[];
  active_before_window: boolean;
  merged_prs: number | null;
  total_commits: number;
  growth_velocity_pct: number;
}

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function useCommitData(username: string) {
  const [today, setToday] = useState(localDate);
  const [data, setData] = useState<CommitData>();
  const [isLoading, setLoading] = useState(!!username);

  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => setToday(localDate()), midnight.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [today]);

  useEffect(() => {
    if (!username) return;
    const controller = new AbortController();
    const { signal } = controller;
    api.get<CommitData>("/commit_activity", {
      params: { username, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      signal,
    }).then(response => setData(response.data)).catch(() => {
      if (!signal.aborted) {
        setData(undefined);
        toaster.create({ title: "Error", description: "Failed to fetch commit data.", type: "error" });
      }
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [username, today]);

  return { today: data?.today ?? today, data, isLoading };
}
