import { apiBaseUrl } from "../api";
import { Avatar } from "@chakra-ui/react";
import Brand from "./Brand";
import ThemeToggle from "./ThemeToggle";
import Tree from "./Tree";
import Loading from "./Loading";
import Contributions from "./tree/Contributions";
import StatsCard from "./tree/StatsCard";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FaFire } from "react-icons/fa";
import { FiArrowLeft, FiBook, FiCheck, FiGitCommit, FiPlus, FiSearch, FiSidebar } from "react-icons/fi";
import ActivityList from "./tree/ActivityList";
import ProfileSearchInput from "./ProfileSearchInput";

import { type CommitDay, useCommitData } from "../hooks/useCommitData";
import { useDayCommits } from "../hooks/useDayCommits";
import { buildActiveDays } from "../utils/commitUtils";
import { dateBefore, nextStreakMilestone, readCheckIns, summarizeActivity, type CheckIns } from "../utils/activity";
import CheckIn from "./CheckIn";
import { toaster } from "./ui/toast";
import type { CommitSortMode } from "../types/Tree.types";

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
  onReconnect?: () => void;
  onLogout: () => void;
}

export default function LoggedInView({
  signedIn,
  username,
  ownTree,
  avatarUrl,
  onViewProfile,
  onShowMyProfile,
  onReconnect,
  onLogout,
}: LoggedInViewProps) {
  const { today, data, isLoading, detailsLoading, detailsFailed, failed, retry, retryDetails } = useCommitData(username);
  const commitDays = data?.commit_days ?? noCommits;
  const [treeLoaded, setTreeLoaded] = useState(false);
  const onTreeLoad = useCallback(() => setTreeLoaded(true), []);
  const storageKey = `bloomit:check-ins:github:${username.toLowerCase()}`;
  const [checkIns, setCheckIns] = useState<CheckIns>(() => ownTree ? readCheckIns(storageKey) : {});
  const calendarAvailable = data?.today === today && data.contribution_days != null;
  const partial = data?.partial ?? false;
  const restricted = data?.restricted_contributions;
  const total = data?.total_contributions;
  const growth = total == null ? null : data?.growth_velocity_pct;
  const recent = useMemo(
    () => summarizeActivity(today, data?.contribution_days ?? [], checkIns),
    [today, data?.contribution_days, checkIns],
  );

  const { activeDays, dates } = recent;
  const { streak, maxStreak } = useMemo(
    () => data?.earlier ? summarizeActivity(today, [...data.earlier, ...dates], {}) : recent,
    [today, data?.earlier, dates, recent],
  );

  function saveCheckIns(next: CheckIns) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setCheckIns(next);
    } catch {
      toaster.create({ title: "Could not save check-ins in this browser.", type: "error" });
    }
  }

  const [sortMode, setSortMode] = useState<CommitSortMode>("date");
  const { results: dayResults, load: loadDay } = useDayCommits(username);
  const contributions = data?.daily_contributions;
  const complete = !!data && !partial;
  // Every active day gets a glowing leaf. Repositories need the commits themselves.
  const treeDays = useMemo(
    () => sortMode === "repository" ? commitDays
      : buildActiveDays({ today, dates, commitDays, complete, contributions, checkIns }),
    [sortMode, today, dates, commitDays, complete, contributions, checkIns],
  );
  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState(() => Number(localStorage.getItem("sidebar-width")) || 380);
  const [viewport, setViewport] = useState(window.innerWidth);
  const compact = collapsed && viewport > 800;
  const checkedIn = Object.hasOwn(checkIns, today);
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

  const pendingHistory = data?.has_history && streak >= 364 && dates.has(dateBefore(today, 364));
  const milestone = nextStreakMilestone(streak);
  const streakLabel = !calendarAvailable ? "Streak unavailable" : pendingHistory ? `${streak}+ day streak` : streak ? `${streak}-day streak` : "No current streak";

  const openSearch = useCallback(() => {
    setCollapsed(false);
    requestAnimationFrame(() => document.getElementById("activity-search")?.focus());
  }, []);

  function openCheckIn() {
    setCollapsed(false);
    requestAnimationFrame(() => {
      const checkIn = document.querySelector<HTMLDetailsElement>("#check-in");
      if (!checkIn) return;
      checkIn.open = true;
      checkIn.querySelector<HTMLElement>("input, summary")?.focus();
    });
  }

  useEffect(() => {
    function search(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      openSearch();
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, [openSearch]);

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
          <p>Couldn’t load the GitHub calendar for {username}.</p>
          <button onClick={retry} disabled={isLoading}>{isLoading ? "Retrying…" : "Retry"}</button>
          {!data && ownTree && <CheckIn today={today} entries={checkIns} onChange={saveCheckIns} />}
        </div>
      )}
      {data && <main>
        <aside className={collapsed ? "collapsed" : ""} style={{ width: collapsed ? 52 : sidebarWidth }}>
          <button className="sidebar-toggle" aria-controls="sidebar" aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}>
            <FiSidebar />
          </button>
          <div id="sidebar">
            <div className="identity" title={compact ? `${username} · ${streakLabel}` : undefined}>
              <Avatar.Root size={compact ? "sm" : "lg"}>
                <Avatar.Fallback name={username} />
                <Avatar.Image alt={username} src={avatarUrl || `https://github.com/${username}.png?size=96`} />
              </Avatar.Root>
              {compact ? (
                <span className="compact-streak" aria-label={streakLabel}>
                  <FaFire className="streak-flame" aria-hidden /> {calendarAvailable ? streak : "?"}
                </span>
              ) : (
                <h1>{username}</h1>
              )}
            </div>
            {!compact && (
              <section className="streak" aria-label="Streak">
                <h2><FaFire className="streak-flame" aria-hidden /> {streakLabel}</h2>
                {!calendarAvailable && <p>GitHub calendar unavailable. Only local check-ins count toward growth.</p>}
                {calendarAvailable && <>
                  <div className="streak-goals">
                    <p>Best streak: {formatDays(maxStreak)}</p>
                    {!pendingHistory && <p>Next milestone: {formatDays(milestone)}</p>}
                  </div>
                  {!pendingHistory && <progress value={streak} max={milestone} aria-label="Progress to next milestone">
                    {streak} of {formatDays(milestone)}
                  </progress>}
                  {ownTree && streak > 0 && !dates.has(today) && <p>Code today to keep it going.</p>}
                </>}
              </section>
            )}
            {ownTree && <CheckIn today={today} entries={checkIns} onChange={saveCheckIns} />}
            <Contributions
              today={today}
              activeDates={dates}
              daily={contributions}
              commitDays={commitDays}
              partial={partial}
              calendarAvailable={calendarAvailable}
              compact={compact}
            >
              <dl>
                <StatsCard value={growth == null ? "N/A" : `${growth > 0 ? "+" : ""}${growth.toFixed(1)}%`} label="vs prior 30 days" />
                <StatsCard value={data.total_commits?.toLocaleString() ?? "N/A"} label={restricted === 0 && !onReconnect ? "Commits" : "Visible commits"} />
                <StatsCard value={calendarAvailable ? activeDays : "N/A"} label="Active days" />
                <StatsCard value={data.merged_prs ?? "N/A"} label="Merged PRs" />
              </dl>
              {restricted != null && restricted > 0 && (
                <p>{restricted.toLocaleString()} private contributions included. GitHub hides their types.</p>
              )}
              {onReconnect && <button className="reconnect" onClick={onReconnect}>Reconnect GitHub for private activity</button>}
            </Contributions>
            {compact && (
              <div className="rail">
                {ownTree && (
                  <button onClick={openCheckIn} title={checkedIn ? "Checked in today" : "Manual check-in"}
                    aria-label={checkedIn ? "Checked in today" : "Manual check-in"}>
                    {checkedIn ? <FiCheck /> : <FiPlus />}
                  </button>
                )}
                <button onClick={openSearch} title="Search activity" aria-label="Search activity"><FiSearch /></button>
                <hr />
                <button aria-pressed={sortMode === "date"} onClick={() => setSortMode("date")}
                  title="Show commits on the tree" aria-label="Show commits on the tree"><FiGitCommit /></button>
                <button aria-pressed={sortMode === "repository"} onClick={() => setSortMode("repository")}
                  title="Show repositories on the tree" aria-label="Show repositories on the tree"><FiBook /></button>
              </div>
            )}
            <ActivityList
              owner={ownTree ? username : undefined}
              partial={partial}
              loading={detailsLoading}
              failed={detailsFailed}
              onRetry={retryDetails}
              commitDays={commitDays}
              sortMode={sortMode}
              onSortModeChange={setSortMode}
            />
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
            visitProfile={failed || isLoading || !calendarAvailable ? undefined : `github:${username.toLowerCase()}`}
            today={today}
            activityDates={dates}
            userId={username}
            streak={streak}
            activeDays={activeDays}
            commitDays={treeDays}
            commitSortMode={sortMode}
            dayResults={dayResults}
            onLoadDay={loadDay}
            onLoad={onTreeLoad}
          />
          {compact && !ownTree && (
            <span className="tree-owner"><span>{username}</span>’s tree</span>
          )}
          {!treeLoaded && <Loading />}
        </section>
      </main>}
    </div>
  );
}
