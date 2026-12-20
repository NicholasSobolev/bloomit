import type { CommitDay } from "../hooks/useCommitData";
import type { CommitSortMode } from "../types/Tree.types";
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
        ? [
            {
              message: selectedCommitDay.message,
              url: selectedCommitDay.url,
              repository: "Unknown repository",
              timestamp: `${selectedCommitDay.date}T00:00:00Z`,
            },
          ]
        : []
  )
    .slice()
    .sort((a, b) => {
      const aTime = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const bTime = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return bTime - aTime;
    });
}
