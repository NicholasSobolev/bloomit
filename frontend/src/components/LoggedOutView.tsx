import { useRef } from "react";
import { FaGithub } from "react-icons/fa";
import { FiArrowUpRight, FiX } from "react-icons/fi";
import Brand from "./Brand";
import GrowingTree from "./GrowingTree";
import ThemeToggle from "./ThemeToggle";
import ProfileSearchInput from "./ProfileSearchInput";

interface LoggedOutViewProps {
  onLogin: () => void;
  onViewProfile: (username: string) => void;
}

export default function LoggedOutView({ onLogin, onViewProfile }: LoggedOutViewProps) {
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
          <p>See your GitHub commits grow into a tree. Track the days you code and pick up where you left off.</p>
          <div className="actions">
            <button className="login" onClick={onLogin}>
              <FaGithub size={22} /> Continue with GitHub
            </button>
            <div className="divider">or explore a public profile</div>
            <ProfileSearchInput onViewProfile={onViewProfile} />
          </div>
        </section>
        <GrowingTree />
      </main>
      <dialog ref={help} aria-labelledby="help-title">
        <button aria-label="Close" onClick={() => help.current?.close()}><FiX /></button>
        <h2 id="help-title">How it works</h2>
        <p>Sign in with GitHub to see your tree, or enter a username or profile URL to explore public activity.</p>
        <p>Commits and merged pull requests grow the branches. Active days and streaks change the colors.</p>
        <p>Group commits by date or repository, then select a highlighted leaf to see the details.</p>
      </dialog>
    </div>
  );
}
