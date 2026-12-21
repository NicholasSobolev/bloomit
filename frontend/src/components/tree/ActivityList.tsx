import { useMemo, useRef, useState } from "react";
import { FiBook, FiChevronRight, FiExternalLink, FiGitCommit, FiSearch, FiX } from "react-icons/fi";
import type { CommitDay } from "../../hooks/useCommitData";
import { buildDisplayCommitGroups, getSelectedCommitDetails } from "../../utils/commitUtils";
import CommitDetailsModal from "./CommitDetailsModal";

interface ActivityListProps {
  commitDays: CommitDay[];
  partial: boolean;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onHighlight: (url: string | null) => void;
}

export default function ActivityList({ commitDays, partial, loading, failed, onRetry, onHighlight }: ActivityListProps) {
  const [view, setView] = useState<"Commits" | "Repositories">("Commits");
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
  const isCommits = view === "Commits";
  const empty = isCommits ? !commits.length : !repos.length;

  return (
    <section className="activity" aria-label="Recent activity">
      <div className="views">
        {(["Commits", "Repositories"] as const).map(label => (
          <button key={label} aria-pressed={view === label} onClick={() => {
            onHighlight(null);
            setView(label);
            setQuery("");
            list.current?.scrollTo(0, 0);
          }}>
            {label === "Commits" ? <FiGitCommit /> : <FiBook />}{label}
          </button>
        ))}
      </div>
      <div className="filter">
        <FiSearch />
        <input
          ref={input}
          id="activity-search"
          placeholder={isCommits ? "Search commits, dates or repos" : "Search repositories"}
          aria-label={`Search ${view.toLowerCase()}`}
          value={query}
          onChange={event => { onHighlight(null); setQuery(event.target.value); list.current?.scrollTo(0, 0); }}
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
        const row = document.activeElement;
        const next = event.key === "ArrowDown" ? row?.nextElementSibling : row?.previousElementSibling;
        if (next instanceof HTMLElement) next.focus();
        else if (event.key === "ArrowUp") input.current?.focus();
      }}>
        {loading && <p role="status">Loading commits…</p>}
        {!loading && failed && <p role="status">
          {commitDays.length ? "Couldn’t refresh all commits. Showing available results." : "GitHub commit details unavailable."}
          {" "}<button className="retry" onClick={onRetry}>Retry</button>
        </p>}
        {!loading && !failed && partial && <p>Showing partial GitHub commit results.</p>}
        {empty && ((!loading && !failed && !partial) || term) && <p>{term ? "No matches. Try a shorter search." : "No commits in the last 30 days. New commits will appear here."}</p>}
        {isCommits ? commits.map(commit => (
          <a
            onMouseEnter={() => onHighlight(commit.url)}
            onMouseLeave={event => onHighlight(event.currentTarget.matches(":focus-visible") ? commit.url : null)}
            onFocus={() => onHighlight(commit.url)}
            onBlur={() => onHighlight(null)}
            key={commit.url} href={commit.url} target="_blank" rel="noreferrer" title={commit.message}>
            <span><strong>{commit.message}</strong><small title={commit.repository}>{commit.repository}</small></span>
            <time dateTime={commit.date}>{new Date(commit.date).toLocaleDateString(undefined, {
              month: "short", day: "numeric", timeZone: "UTC",
            })}</time>
            <FiExternalLink />
          </a>
        )) : repos.map(repo => (
          <button key={repo.date} onClick={() => setSelected(repo)}>
            <span>{repo.date}</span><small>{repo.count} {repo.count === 1 ? "commit" : "commits"}</small>
            <FiChevronRight />
          </button>
        ))}
      </div>
      <CommitDetailsModal selectedCommitDay={selected} selectedCommitDetails={selected?.commits ?? []} onClose={() => setSelected(null)} />
    </section>
  );
}
