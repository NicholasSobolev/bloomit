import { apiBaseUrl } from "../api";
import { Avatar } from "@chakra-ui/react";
import Brand from "./Brand";
import ThemeToggle from "./ThemeToggle";
import Tree from "./Tree";
import Loading from "./Loading";
import StatsCard from "./tree/StatsCard";
import { useCallback, useEffect, useState } from "react";
import { FaFire } from "react-icons/fa";
import { FiArrowLeft, FiSidebar } from "react-icons/fi";
import ActivityList from "./tree/ActivityList";
import ProfileSearchInput from "./ProfileSearchInput";

import { type CommitDay, useCommitData } from "../hooks/useCommitData";
import { dateBefore, nextStreakMilestone, readCheckIns, summarizeActivity, type CheckIns } from "../utils/activity";
import CheckIn from "./CheckIn";
import { toaster } from "./ui/toast";

const noCommits: CommitDay[] = [];

function formatDays(days: number) {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

interface LoggedInViewProps {
  signedIn: boolean;
  username: string;
  ownTree: boolean;
  avatarUrl: string;
  onViewProfile: (username: string) => void;
  onShowMyProfile?: () => void;
  onLogout: () => void;
}

export default function LoggedInView({
  signedIn,
  username,
  ownTree,
  avatarUrl,
  onViewProfile,
  onShowMyProfile,
  onLogout,
}: LoggedInViewProps) {
  const { today, data, isLoading, failed, retry } = useCommitData(username);
  const commitDays = data?.commit_days ?? noCommits;
  const [highlightedUrl, setHighlightedUrl] = useState<string | null>(null);
  const [treeLoaded, setTreeLoaded] = useState(false);
  const onTreeLoad = useCallback(() => setTreeLoaded(true), []);
  const storageKey = username ? `bloomit:check-ins:github:${username.toLowerCase()}` : "bloomit:check-ins:guest";
  const [checkIns, setCheckIns] = useState<CheckIns>(() => ownTree ? readCheckIns(storageKey) : {});
  const { activeDays, streak, maxStreak, dates } =
    summarizeActivity(today, commitDays.map(day => day.date), checkIns, data?.today === today && data.active_before_window);

  function saveCheckIns(next: CheckIns) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setCheckIns(next);
    } catch {
      toaster.create({ title: "Could not save check-ins in this browser.", type: "error" });
    }
  }

  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState(() => Number(localStorage.getItem("sidebar-width")) || 380);
  const [viewport, setViewport] = useState(window.innerWidth);
  const compact = collapsed && viewport > 800;
  const minWidth = 320;
  const maxWidth = Math.max(minWidth, Math.floor(viewport * 0.6));
  const sidebarWidth = Math.min(maxWidth, Math.max(minWidth, width));

  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function resizeSidebar(value: number) {
    setWidth(Math.min(maxWidth, Math.max(minWidth, value)));
  }

  const week = Array.from({ length: 7 }, (_, index) => {
    const key = dateBefore(today, 6 - index);
    return {
      key,
      day: new Date(key).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }),
      count: commitDays.find(day => day.date === key)?.count ?? 0,
      checkedIn: Object.hasOwn(checkIns, key),
    };
  });

  const milestone = nextStreakMilestone(streak);
  const streakLabel = streak ? `${streak}-day streak` : "No current streak";

  useEffect(() => {
    if (!username) return;
    function search(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setCollapsed(false);
      requestAnimationFrame(() => document.getElementById("activity-search")?.focus());
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, [username]);

  if (isLoading && !data) return <Loading />;

  return (
    <div className="dashboard">
      <header>
        <Brand />
        {apiBaseUrl && <ProfileSearchInput onViewProfile={onViewProfile} />}
        <nav>
          <ThemeToggle />
          {onShowMyProfile ? (
            <button className="return-tree" onClick={onShowMyProfile}>
              <FiArrowLeft /> Back to my tree
            </button>
          ) : (
            <button onClick={onLogout}>{signedIn ? "Logout" : "Back"}</button>
          )}
        </nav>
      </header>
      {failed && (
        <div className="activity-error" role="alert">
          <p>Couldn’t load GitHub activity for {username}.{data && ` Showing results from ${data.today}.`}</p>
          <button onClick={retry} disabled={isLoading}>{isLoading ? "Retrying…" : "Retry"}</button>
          {!data && ownTree && <CheckIn today={today} entries={checkIns} onChange={saveCheckIns} />}
        </div>
      )}
      {(!username || data) && <main>
        <aside className={collapsed ? "collapsed" : ""} style={{ width: collapsed ? 52 : sidebarWidth }}>
          <button className="sidebar-toggle" aria-controls="sidebar" aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}>
            <FiSidebar />
          </button>
          <div id="sidebar">
            <div className="identity" title={compact ? `${username || "My tree"} · ${streakLabel}` : undefined}>
              <Avatar.Root size={compact ? "sm" : "lg"}>
                <Avatar.Fallback name={username || "My tree"} />
                <Avatar.Image alt={username || "My tree"} src={username ? avatarUrl || `https://github.com/${username}.png?size=96` : "/sprout.svg"} />
              </Avatar.Root>
              {compact ? (
                <span className="compact-streak" aria-label={streakLabel}>
                  <FaFire className="streak-flame" aria-hidden /> {streak}
                </span>
              ) : (
                <h1>{username || "My tree"}</h1>
              )}
            </div>
            {!compact && (
              <section className="streak" aria-label="Streak">
                <h2><FaFire className="streak-flame" aria-hidden /> {streakLabel}</h2>
                <p>Longest (30-day window): {formatDays(maxStreak)}</p>
                <p>{milestone ? `Next milestone: ${formatDays(milestone)}` : "30-day milestone reached"}</p>
                {ownTree && streak > 0 && !dates.has(today) && <p>Code today to keep it going.</p>}
              </section>
            )}
            {ownTree && <CheckIn today={today} entries={checkIns} onChange={saveCheckIns} />}
            <section className="week">
              <h2>Last 7 days</h2>
              <ol>
                {week.map(({ key, day, count, checkedIn }) => (
                  <li key={key} title={`${key} • ${count} commits${checkedIn ? ", checked in" : ""}`}>
                    {day}<span className={count || checkedIn ? "coded" : ""}>{count || (checkedIn ? "✓" : "·")}</span>
                  </li>
                ))}
              </ol>
            </section>
            <details className="summary">
              <summary>Last 30 days</summary>
              <dl>
                {data && <StatsCard value={data.total_commits.toLocaleString()} label="Commits" />}
                <StatsCard value={activeDays} label="Active days" />
                {data && <StatsCard value={data.merged_prs ?? "N/A"} label="Merged PRs" />}
                {data && <StatsCard value={`${data.growth_velocity_pct > 0 ? "+" : ""}${data.growth_velocity_pct.toFixed(1)}%`} label="vs prior 30 days" />}
              </dl>
            </details>
            {username && <ActivityList commitDays={commitDays} onHighlight={setHighlightedUrl} />}
          </div>
          {!collapsed && (
            <div className="resize-handle" role="separator" aria-label="Resize sidebar"
              aria-orientation="vertical" aria-controls="sidebar" tabIndex={0}
              aria-valuenow={sidebarWidth} aria-valuemin={minWidth} aria-valuemax={maxWidth}
              onPointerDown={event => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={event => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) resizeSidebar(event.clientX);
              }}
              onLostPointerCapture={() => localStorage.setItem("sidebar-width", String(sidebarWidth))}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                resizeSidebar(sidebarWidth + (event.key === "ArrowLeft" ? -16 : 16));
              }}
              onBlur={() => localStorage.setItem("sidebar-width", String(sidebarWidth))}
            />
          )}
        </aside>
        <section className="canvas" aria-label="Activity tree">
          <Tree
            highlightedUrl={compact ? null : highlightedUrl}
            visitProfile={failed || isLoading ? undefined : username ? `github:${username.toLowerCase()}` : "guest"}
            today={today}
            checkIns={checkIns}
            userId={username || "guest"}
            streak={streak}
            activeDays={activeDays}
            commitDays={commitDays}
            onLoad={onTreeLoad}
          />
          {compact && !ownTree && username && (
            <span className="tree-owner"><span>{username}</span>’s tree</span>
          )}
          {!treeLoaded && <Loading />}
        </section>
      </main>}
    </div>
  );
}
