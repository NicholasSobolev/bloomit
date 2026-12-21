import { apiBaseUrl, loginConfigError } from "../api";
import { useRef } from "react";
import { FaGithub } from "react-icons/fa";
import { FiArrowUpRight, FiX } from "react-icons/fi";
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

  return (
    <div className="landing">
      <header>
        <Brand />
        <nav>
          <ThemeToggle />
          <button onClick={() => help.current?.showModal()}>How it works</button>
          <a href="https://github.com/NicholasSobolev/bloomit" target="_blank" rel="noreferrer">
            <FaGithub size={19} /> GitHub <FiArrowUpRight />
          </a>
        </nav>
      </header>
      <main className="hero">
        <section>
          <h1>Grow a steady<br />coding habit.</h1>
          <p>Grow your tree with GitHub contributions or daily check-ins. Tutorials and practice count too.</p>
          <div className="actions">
            {!loginConfigError && <button className="login" onClick={onLogin}>
              <FaGithub size={22} /> Continue with GitHub
            </button>}
            <button className={!loginConfigError ? "start-local" : "login"} onClick={onStart}>
              Start without GitHub
            </button>
            {loginConfigError && <p role="alert">GitHub login is unavailable. {loginConfigError}</p>}
            {apiBaseUrl && (
              <>
                <div className="divider">or explore a public profile</div>
                <ProfileSearchInput onViewProfile={onViewProfile} />
              </>

            )}
          </div>
        </section>
        <GrowingTree />
      </main>
      <dialog ref={help} aria-labelledby="help-title">
        <button aria-label="Close" onClick={() => help.current?.close()}><FiX /></button>
        <h2 id="help-title">How it works</h2>
        <p>Start without GitHub or sign in to include GitHub contributions. Use “I coded today” to log practice and optionally note what you learned. Check-ins stay in this browser.</p>
        <p>Your tree grows once per active day in the last 30 days. A local check-in, a day marked on your public GitHub contribution calendar, or both count as one day.</p>
        <p>Group commits by date or repository, then select a highlighted leaf to see the details.</p>
      </dialog>
    </div>
  );
}
