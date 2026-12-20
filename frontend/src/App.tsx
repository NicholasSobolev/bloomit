import "./App.css";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { useGitHubAuth } from "./hooks/useGitHubAuth";
import { useCommitData } from "./hooks/useCommitData";
import Loading from "./components/Loading";
import LoggedOutView from "./components/LoggedOutView";

const LoggedInView = lazy(() => import("./components/LoggedInView"));

function App() {
  const { token, username, avatarUrl, isInitializing, login, logout } =
    useGitHubAuth();
  const [profileUsername, setProfileUsername] = useState("");
  const activeUsername = profileUsername || username;
  const { streak, maxStreak, totalCommits, growthVelocityPct, daysWithCommits, mergedPRs, commitDays, isLoading } =
    useCommitData(token, activeUsername, false);
  const [treeLoaded, setTreeLoaded] = useState(false);
  const handleTreeLoad = useCallback(() => setTreeLoaded(true), []);

  useEffect(() => {
    setTreeLoaded(false);
  }, [activeUsername]);

  const handleExit = () => {
    if (token) {
      logout();
    }
    setProfileUsername("");
  };

  return (
    <Suspense fallback={<Loading />}>
      {isInitializing || isLoading ? (
          <Loading />
      ) : !token && !profileUsername ? (
        <LoggedOutView
          onLogin={login}
          onViewProfile={setProfileUsername}
        />
      ) : (
        <LoggedInView
          token={token}
          username={activeUsername}
          viewerUsername={username}
          avatarUrl={profileUsername ? "" : avatarUrl}
          streak={streak}
          maxStreak={maxStreak}
          daysWithCommits={daysWithCommits}
          mergedPRs={mergedPRs}
          totalCommits={totalCommits}
          growthVelocityPct={growthVelocityPct}
          commitDays={commitDays}
          treeLoaded={treeLoaded}
          onTreeLoad={handleTreeLoad}
          onViewProfile={setProfileUsername}
          onShowMyProfile={() => setProfileUsername("")}
          onLogout={handleExit}
          exitLabel={token ? "Logout" : "Back"}
        />
      )}
      <Toaster />
    </Suspense>
  );
}
export default App;
