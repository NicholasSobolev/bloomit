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
  /** All GitHub contributions that day, when the calendar gives counts. */
  contributions?: number;
  /** The day is active, but its commits are not all loaded yet. */
  pending?: boolean;
  /** Note from a local check-in. */
  note?: string;
}

interface CommitStats {
  total_commits: number | null;
  growth_velocity_pct: number | null;
}

interface Summary extends Partial<CommitStats> {
  today: string;
  contribution_days: string[];
  has_history?: boolean;
  earlier?: string[];
  total_contributions?: number;
  restricted_contributions?: number;
  daily_contributions?: Record<string, number>;
}

interface Details extends CommitStats {
  today: string;
  partial: boolean;
  search_failed: boolean;
  stale?: boolean;
  commit_days: CommitDay[];
  merged_prs: number | null;
}

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function useCommitData(username: string) {
  const [today, setToday] = useState(localDate);
  const [summary, setSummary] = useState<Summary>();
  const [details, setDetails] = useState<Details>();
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(!!username);
  const [failed, setFailed] = useState(false);
  const [detailsAttempt, setDetailsAttempt] = useState(0);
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
    const params = { username, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    async function loadSummary() {
      try {
        const { data } = await api.get<Summary>("/commit_activity", {
          params: { ...params, part: "summary" }, signal,
        });
        if (signal.aborted) return;
        setSummary(data);
        setFailed(false);
        setLoading(false);
        if (!data.has_history) return;
        try {
          const { data: earlier } = await api.get<string[]>("/commit_activity", {
            params: { ...params, part: "history" }, signal,
          });
          if (!signal.aborted) setSummary({ ...data, earlier, has_history: false });
        } catch {
          // Keep the recent calendar usable if older years are unavailable.
        }
      } catch {
        if (!signal.aborted) {
          setFailed(true);
          setLoading(false);
        }
      }
    }

    // Skip the discarded Strict Mode mount before starting GitHub requests.
    queueMicrotask(() => {
      if (signal.aborted) return;
      void loadSummary();
    });
    return () => controller.abort();
  }, [username, today, attempt]);

  useEffect(() => {
    if (!username) return;
    const controller = new AbortController();
    const { signal } = controller;
    const params = { username, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    queueMicrotask(() => {
      if (signal.aborted) return;
      api.get<Details>("/commit_activity", {
        params: { ...params, part: "details", refresh: detailsAttempt ? 1 : undefined }, signal,
      }).then(response => {
        if (signal.aborted) return;
        const result = response.data;
        setDetailsFailed(result.search_failed);
        setDetails(previous => result.search_failed && previous?.today === today && previous.commit_days.length
          ? { ...previous, stale: true } : result);
      }).catch(() => {
        if (!signal.aborted) setDetailsFailed(true);
      }).finally(() => {
        if (!signal.aborted) setDetailsLoading(false);
      });
    });
    return () => controller.abort();
  }, [username, today, detailsAttempt]);

  function retryDetails() {
    setDetailsLoading(true);
    setDetailsAttempt(value => value + 1);
  }

  function retry() {
    setLoading(true);
    setAttempt(value => value + 1);
  }

  const recent = details?.today === today ? details : undefined;
  const calendar = summary?.today === today ? summary : undefined;
  const data = calendar || recent ? {
    ...recent,
    ...calendar,
    partial: recent?.partial ?? true,
  } : undefined;
  return { today, data, isLoading, detailsLoading, detailsFailed, failed, retry, retryDetails };
}
