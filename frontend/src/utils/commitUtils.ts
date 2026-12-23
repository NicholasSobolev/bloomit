import type { CommitDay } from "../hooks/useCommitData";
import type { DayResult } from "../hooks/useDayCommits";
import type { CommitSortMode } from "../types/Tree.types";
import { type CheckIns, dateBefore } from "./activity.ts";

/** One entry per active day in the 30-day window, whether or not its commits are loaded. */
export function buildActiveDays({ today, dates, commitDays, complete, contributions, checkIns }: {
  today: string;
  dates: ReadonlySet<string>;
  commitDays: CommitDay[];
  complete: boolean;
  contributions?: Record<string, number>;
  checkIns: CheckIns;
}): CommitDay[] {
  const loaded = new Map(commitDays.map(day => [day.date, day]));
  return Array.from({ length: 30 }, (_, i) => dateBefore(today, 29 - i))
    .filter(date => dates.has(date) || loaded.has(date))
    .map(date => ({
      ...(loaded.get(date) ?? { date, count: 0, message: "", url: "", commits: [] }),
      contributions: contributions?.[date],
      pending: !complete,
      note: checkIns[date],
    }));
}

/** Adds commits loaded for one day to those already known. */
export function withDayResult(day: CommitDay, result?: DayResult): CommitDay {
  if (!day.pending || !result || typeof result === "string") return day;
  const commits = [...new Map([...day.commits, ...result.commits].map(commit => [commit.url, commit])).values()];
  return { ...day, commits, count: commits.length, pending: false };
}

/** Explains a day that has no commits to list, or an incomplete list. */
export function describeDay(day: CommitDay, result?: DayResult) {
  if (day.pending && result === "loading") return "Loading commits…";
  if (day.pending && result === "failed") return "Couldn’t load this day’s commits.";
  if (day.commits.length) {
    return typeof result === "object" && result.partial ? "Showing the commits GitHub returned. There may be more." : "";
  }
  if (day.note !== undefined && !day.contributions) return day.note || "Checked in.";
  if (day.pending) return "Hover or click to load commits.";
  return "No public commits found. This day may include reviews, issues or private work.";
}

/** Drops the owner from repositories that belong to the given user. */
export function shortRepository(repository: string, owner?: string) {
  return owner && repository.toLowerCase().startsWith(`${owner.toLowerCase()}/`)
    ? repository.slice(owner.length + 1) : repository;
}

export function buildDisplayCommitGroups(
  commitDays: CommitDay[],
  commitSortMode: CommitSortMode,
): CommitDay[] {
  if (commitSortMode === "date") return commitDays;
  const repoMap = new Map<string, CommitDay["commits"]>();
  for (const day of commitDays) {
    const dayCommits =
      day.commits && day.commits.length > 0
        ? day.commits
        : [
            {
              message: day.message,
              url: day.url,
              repository: "Unknown repository",
              timestamp: `${day.date}T00:00:00Z`,
            },
          ];
    for (const entry of dayCommits) {
      const repository = entry.repository || "Unknown repository";
      const current = repoMap.get(repository) ?? [];
      current.push(entry);
      repoMap.set(repository, current);
    }
  }
  return Array.from(repoMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([repository, commits]) => {
      const sortedCommits = commits
        .slice()
        .sort(
          (a, b) =>
            (new Date(b.timestamp || "").getTime() || 0) -
            (new Date(a.timestamp || "").getTime() || 0),
        );
      const first = sortedCommits[0];
      return {
        date: repository,
        count: sortedCommits.length,
        message: first?.message || "",
        url: first?.url || "",
        commits: sortedCommits,
      };
    });
}
export function sortCommitGroupsForSketch(
  groups: CommitDay[],
  commitSortMode: CommitSortMode,
): CommitDay[] {
  if (commitSortMode === "repository") return [...groups];
  return [...groups].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );
}
export function getSelectedCommitDetails(
  selectedCommitDay: CommitDay | null,
): CommitDay["commits"] {
  return (
    selectedCommitDay?.commits && selectedCommitDay.commits.length > 0
      ? selectedCommitDay.commits
      : selectedCommitDay
        ? selectedCommitDay.url ? [
            {
              message: selectedCommitDay.message,
              url: selectedCommitDay.url,
              repository: "Unknown repository",
              timestamp: `${selectedCommitDay.date}T00:00:00Z`,
            },
          ] : []
        : []
  )
    .slice()
    .sort((a, b) => {
      const aTime = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const bTime = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return bTime - aTime;
    });
}
