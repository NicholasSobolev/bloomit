import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { CommitDay } from "./useCommitData";

export type DayResult = "loading" | "failed" | { commits: CommitDay["commits"]; partial: boolean };
export type DayResults = Readonly<Record<string, DayResult>>;

/** Loads a single day's commits on request and remembers them for this profile. */
export function useDayCommits(username: string) {
  const [results, setResults] = useState<DayResults>({});
  const requested = useRef(new Set<string>());
  const controller = useRef<AbortController>(null);

  useEffect(() => {
    const current = controller.current = new AbortController();
    const dates = requested.current;
    return () => {
      current.abort();
      dates.clear();
    };
  }, []);

  const load = useCallback((date: string) => {
    if (requested.current.has(date)) return;
    const signal = controller.current?.signal;
    requested.current.add(date);
    const save = (result: DayResult) => setResults(previous => ({ ...previous, [date]: result }));
    save("loading");
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api.get<Exclude<DayResult, string>>("/commit_activity", {
      params: { username, timezone, part: "day", date }, signal,
    }).then(({ data }) => save(data)).catch(() => {
      if (signal?.aborted) return;
      requested.current.delete(date);
      save("failed");
    });
  }, [username]);

  return { results, load };
}
