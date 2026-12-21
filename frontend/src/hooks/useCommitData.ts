import { useState, useEffect } from "react";
import { api } from "../api";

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
  contribution_days: string[] | null;
  merged_prs: number | null;
  total_commits: number | null;
  growth_velocity_pct: number | null;
}

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function useCommitData(username: string) {
  const [today, setToday] = useState(localDate);
  const [data, setData] = useState<CommitData>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
    }).then(response => {
      if (signal.aborted) return;
      setData(response.data);
      setFailed(false);
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [username, today, attempt]);

  function retry() {
    setLoading(true);
    setAttempt(value => value + 1);
  }

  return { today, data, isLoading, failed, retry };
}
