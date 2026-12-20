import { Avatar } from "@chakra-ui/react";
import Brand from "./Brand";
import ThemeToggle from "./ThemeToggle";
import Tree from "./Tree";
import Loading from "./Loading";
import StatsCard from "./tree/StatsCard";
import { useEffect, useState } from "react";
import { FiSidebar } from "react-icons/fi";
import ActivityList from "./tree/ActivityList";
import ProfileSearchInput from "./ProfileSearchInput";

import type { CommitDay } from "../hooks/useCommitData";

interface LoggedInViewProps {
  token: string | null;
  username: string;
  viewerUsername: string;
  avatarUrl: string;
  streak: number;
  maxStreak: number;
  daysWithCommits: number;
  mergedPRs: number;
  totalCommits: number;
  growthVelocityPct: number;
  commitDays: CommitDay[];
  treeLoaded: boolean;
  onTreeLoad: () => void;
  onViewProfile: (username: string) => void;
  onShowMyProfile: () => void;
  onLogout: () => void;
  exitLabel: string;
}

export default function LoggedInView({
  token,
  username,
  viewerUsername,
  avatarUrl,
  streak,
  maxStreak,
  daysWithCommits,
  mergedPRs,
  totalCommits,
  growthVelocityPct,
  commitDays,
  treeLoaded,
  onTreeLoad,
  onViewProfile,
  onShowMyProfile,
  onLogout,
  exitLabel,
}: LoggedInViewProps) {
  const isViewingOtherProfile = !!viewerUsername && username !== viewerUsername;

  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState(() => Number(localStorage.getItem("sidebar-width")) || 380);
  const [viewport, setViewport] = useState(window.innerWidth);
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
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + index - 6);
    const key = date.toISOString().slice(0, 10);
    return { key, day: date.toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }),
      count: commitDays.find(day => day.date === key)?.count ?? 0 };
  });

  useEffect(() => {
    function search(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setCollapsed(false);
      requestAnimationFrame(() => document.getElementById("activity-search")?.focus());
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, []);

  return (
    <div className="dashboard">
      <header>
        <Brand />
        <ProfileSearchInput token={token} onViewProfile={onViewProfile} />
        <nav>
          <ThemeToggle />
          {isViewingOtherProfile && <button onClick={onShowMyProfile}>My tree</button>}
          <button onClick={onLogout}>{exitLabel}</button>
        </nav>
      </header>
      <main>
        <aside className={collapsed ? "collapsed" : ""} style={{ width: collapsed ? 52 : sidebarWidth }}>
          <button className="sidebar-toggle" aria-controls="sidebar" aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}>
            <FiSidebar />
          </button>
          <div id="sidebar" hidden={collapsed}>
            <div className="identity">
              <Avatar.Root size="lg">
                <Avatar.Fallback name={username} />
                <Avatar.Image src={avatarUrl || `https://github.com/${username}.png?size=96`} />
              </Avatar.Root>
              <div>
                <h1>{username}</h1>
                <p>{streak ? `${streak}-day streak` : "No active streak"} • {totalCommits} commits in 30 days</p>
              </div>
            </div>
            <section className="week">
              <h2>Last 7 days</h2>
              <ol>
                {week.map(({ key, day, count }) => (
                  <li key={key} title={`${key} • ${count} commits`}>
                    {day}<span className={count ? "coded" : ""}>{count || "·"}</span>
                  </li>
                ))}
              </ol>
            </section>
            <details className="summary">
              <summary>Last 30 days</summary>
              <dl>
                <StatsCard value={totalCommits.toLocaleString()} label="Commits" />
                <StatsCard value={daysWithCommits} label="Active days" />
                <StatsCard value={streak} label="Streak" />
                <StatsCard value={mergedPRs ?? "N/A"} label="Merged PRs" />
                <StatsCard value={maxStreak} label="Best streak" />
                <StatsCard value={`${growthVelocityPct > 0 ? "+" : ""}${growthVelocityPct.toFixed(1)}%`} label="vs prior 30 days" />
              </dl>
            </details>
            <ActivityList commitDays={commitDays} />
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
            userId={username}
            totalCommits={totalCommits}
            mergedPRs={mergedPRs}
            streak={streak}
            daysWithCommits={daysWithCommits}
            commitDays={commitDays}
            onLoad={onTreeLoad}
          />
          {!treeLoaded && <Loading />}
        </section>
      </main>
    </div>
  );
}
