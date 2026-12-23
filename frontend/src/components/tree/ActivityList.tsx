import { Fragment, useMemo, useRef, useState } from "react";
import { FiBook, FiChevronRight, FiExternalLink, FiGitCommit, FiSearch, FiX } from "react-icons/fi";
import type { CommitDay } from "../../hooks/useCommitData";
import type { CommitSortMode } from "../../types/Tree.types";
import { buildDisplayCommitGroups, getSelectedCommitDetails, shortRepository } from "../../utils/commitUtils";
import CommitDetailsModal from "./CommitDetailsModal";

interface ActivityListProps {
  /** Set on your own tree, where repeating your username adds nothing. */
  owner?: string;
  commitDays: CommitDay[];
  sortMode: CommitSortMode;
  onSortModeChange: (mode: CommitSortMode) => void;
  partial: boolean;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}

export default function ActivityList({ owner, commitDays, sortMode, onSortModeChange, partial, loading, failed, onRetry }: ActivityListProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CommitDay | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const activity = useMemo(() => {
    const commits = commitDays.flatMap(day => getSelectedCommitDetails(day)
      .map(commit => ({ ...commit, date: day.date })))
      .sort((a, b) => b.date.localeCompare(a.date));
    const repos = buildDisplayCommitGroups(commitDays, "repository")
      .sort((a, b) => (b.commits[0].timestamp ?? "").localeCompare(a.commits[0].timestamp ?? ""));
    return { commits, repos };
  }, [commitDays]);

  const term = query.trim().toLowerCase();
  const commits = activity.commits.filter(c =>
    [c.message, c.repository, c.date].some(field => field.toLowerCase().includes(term)));
  const repos = activity.repos.filter(repo => repo.date.toLowerCase().includes(term));
  const isCommits = sortMode === "date";
  const empty = isCommits ? !commits.length : !repos.length;

  return (
    <section className="activity" aria-label="Recent activity">
      <div className="views">
        {(["date", "repository"] as const).map(mode => (
          <button key={mode} aria-pressed={sortMode === mode} onClick={() => {
            onSortModeChange(mode);
            setQuery("");
            list.current?.scrollTo(0, 0);
          }}>
            {mode === "date" ? <><FiGitCommit />Commits</> : <><FiBook />Repositories</>}
          </button>
        ))}
      </div>
      <div className="filter">
        <FiSearch />
        <input
          ref={input}
          id="activity-search"
          placeholder={isCommits ? "Search commits…" : "Search repositories…"}
          aria-label={isCommits ? "Search commits" : "Search repositories"}
          value={query}
          onChange={event => { setQuery(event.target.value); list.current?.scrollTo(0, 0); }}
          onKeyDown={event => {
            if (event.key === "Escape") setQuery("");
            if (event.key === "Enter") list.current?.querySelector<HTMLElement>("a,button")?.click();
            if (event.key === "ArrowDown") {
              event.preventDefault();
              list.current?.querySelector<HTMLElement>("a,button")?.focus();
            }
          }}
        />
        {query ? <button aria-label="Clear search" onClick={() => {
          setQuery("");
          input.current?.focus();
        }}><FiX /></button> : <kbd>{navigator.platform.includes("Mac") ? "⌘ K" : "Ctrl K"}</kbd>}
      </div>
      <div className="results" ref={list} onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        // Skip over the date headers between rows.
        const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("a,button")];
        const index = rows.findIndex(row => row === document.activeElement);
        const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) next.focus();
        else if (event.key === "ArrowUp") input.current?.focus();
      }}>
        {loading && <p role="status">Loading commits…</p>}
        {!loading && failed && <p role="status">
          {commitDays.length ? "Couldn’t refresh all commits. Showing available results." : "GitHub commit details unavailable."}
          {" "}<button className="retry" onClick={onRetry}>Retry</button>
        </p>}
        {!loading && !failed && partial && <p>Showing partial GitHub commit results.</p>}
        {empty && ((!loading && !failed && !partial) || term) && <p>{term ? "No matches. Try a shorter search." : "No commits in the last 30 days. New commits will appear here."}</p>}
        {isCommits ? commits.map((commit, index) => (
          <Fragment key={commit.url}>
            {commit.date !== commits[index - 1]?.date && (
              <h3><time dateTime={commit.date}>{new Date(commit.date).toLocaleDateString(undefined, {
                weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
              })}</time></h3>
            )}
            <a href={commit.url} target="_blank" rel="noreferrer" title={commit.message}>
              <span><strong>{commit.message}</strong><small title={commit.repository}>{shortRepository(commit.repository, owner)}</small></span>
              <FiExternalLink aria-hidden />
            </a>
          </Fragment>
        )) : repos.map(repo => (
          <button key={repo.date} onClick={() => setSelected(repo)}>
            <span title={repo.date}>{shortRepository(repo.date, owner)}</span><small>{repo.count} {repo.count === 1 ? "commit" : "commits"}</small>
            <FiChevronRight />
          </button>
        ))}
      </div>
      <CommitDetailsModal selectedCommitDay={selected} selectedCommitDetails={selected?.commits ?? []} onClose={() => setSelected(null)} />
    </section>
  );
}
