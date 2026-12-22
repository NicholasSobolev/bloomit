import { apiBaseUrl, loginConfigError } from "../api";
import { useRef } from "react";
import { FaGithub } from "react-icons/fa";
import { FiCode, FiX } from "react-icons/fi";
import Brand from "./Brand";
import GrowingTree from "./GrowingTree";
import ThemeToggle from "./ThemeToggle";
import ProfileSearchInput from "./ProfileSearchInput";

interface LoggedOutViewProps {
  onStart: () => void;
  onLogin: () => void;
  onViewProfile: (username: string) => void;
}

export default function LoggedOutView({ onStart, onLogin, onViewProfile }: LoggedOutViewProps) {
  const help = useRef<HTMLDialogElement>(null);
  const privacy = useRef<HTMLDialogElement>(null);

  return (
    <div className="landing">
      <header>
        <Brand />
        <nav>
          <ThemeToggle />
          <button onClick={() => help.current?.showModal()}>How it works</button>
          <a href="https://github.com/NicholasSobolev/bloomit" target="_blank" rel="noreferrer">
            <FiCode size={18} /> Source Code
          </a>
        </nav>
      </header>
      <main className="hero">
        <section>
          <h1>Watch your<br />code grow.</h1>
          <p>Turn your GitHub activity into a living tree. Build streaks and watch your consistency take root.</p>
          <div className="actions">
            {!loginConfigError && <button className="login" onClick={onLogin}>
              <FaGithub size={22} /> Continue with GitHub
            </button>}
            <button className={!loginConfigError ? "start-local" : "login"} onClick={onStart}>
              Continue as guest
            </button>
            {loginConfigError && <p role="alert">GitHub login is unavailable. {loginConfigError}</p>}
            {apiBaseUrl && (
              <>
                <div className="divider">Or preview a public profile</div>
                <ProfileSearchInput onViewProfile={onViewProfile} />
              </>

            )}
          </div>
        </section>
        <GrowingTree />
      </main>
      <footer>
        <button onClick={() => privacy.current?.showModal()}>Privacy</button>
        <i aria-hidden="true" />
        <a href="https://github.com/NicholasSobolev/bloomit/issues" target="_blank" rel="noreferrer">Feedback</a>
        <i aria-hidden="true" />
        <a href="https://github.com/NicholasSobolev" target="_blank" rel="noreferrer">Made by Nicholas</a>
      </footer>
      <dialog ref={help} aria-labelledby="help-title">
        <button aria-label="Close" onClick={() => help.current?.close()}><FiX /></button>
        <h2 id="help-title">How it works</h2>
        <p>Continue as a guest or sign in to include GitHub contributions. Use “I coded today” to log practice and optionally note what you learned. Check-ins stay in this browser.</p>
        <p>Your tree grows once per active day in the last 30 days. A local check-in, a day marked on your public GitHub contribution calendar, or both count as one day.</p>
        <p>Switch between Commits and Repositories in the sidebar to regroup the tree’s highlighted leaves, then select a highlighted leaf to see the details.</p>
      </dialog>
      <dialog ref={privacy} aria-labelledby="privacy-title">
        <button aria-label="Close" onClick={() => privacy.current?.close()}><FiX /></button>
        <h2 id="privacy-title">Privacy</h2>
        <p>Your check-ins, notes and display settings stay in this browser. Clearing your site data removes them.</p>
        <p>If you connect GitHub, Bloomit asks to read your profile, which includes private contribution counts. Your access token is kept in a browser cookie that page scripts can’t read, and logging out deletes it.</p>
        <p>Bloomit’s server uses GitHub to load the activity you view and keeps recent results in temporary memory. It has no database of users or activity.</p>
      </dialog>
    </div>
  );
}
