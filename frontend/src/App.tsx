import "./App.css";
import { lazy, Suspense, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { useGitHubAuth } from "./hooks/useGitHubAuth";
import Loading from "./components/Loading";
import LoggedOutView from "./components/LoggedOutView";

const LoggedInView = lazy(() => import("./components/LoggedInView"));

function App() {
  const { username, avatarUrl, needsReconnect, isInitializing, login, logout } = useGitHubAuth();
  const [profile, setProfile] = useState("");
  const [guest, setGuest] = useState(() => sessionStorage.getItem("guest") === "true");
  const localTree = guest && !username;
  const ownTree = !profile && (localTree || !!username);

  function viewProfile(name: string) {
    setProfile(name.toLowerCase() === username.toLowerCase() ? "" : name);
  }

  function exit() {
    if (username) void logout();
    sessionStorage.removeItem("guest");
    setGuest(false);
    setProfile("");
  }

  return (
    <Suspense fallback={<Loading />}>
      {isInitializing ? (
        <Loading />
      ) : !ownTree && !profile ? (
        <LoggedOutView
          onLogin={login}
          onStart={() => {
            sessionStorage.setItem("guest", "true");
            setGuest(true);
          }}
          onViewProfile={viewProfile}
        />
      ) : (
        <LoggedInView
          key={profile ? `public:${profile}` : `personal:${username}`}
          signedIn={!!username}
          username={profile || username}
          avatarUrl={profile ? "" : avatarUrl}
          ownTree={ownTree}
          onViewProfile={viewProfile}
          onShowMyProfile={profile && (username || localTree) ? () => setProfile("") : undefined}
          onReconnect={ownTree && needsReconnect ? login : undefined}
          onLogout={exit}
        />
      )}
      <Toaster />
    </Suspense>
  );
}
export default App;
