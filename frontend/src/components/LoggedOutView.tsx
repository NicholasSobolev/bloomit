import { apiBaseUrl, loginConfigError } from "../api";
import { useEffect, useRef, useState } from "react";
import { FaGithub } from "react-icons/fa";
import { FiArrowUpRight, FiPause, FiPlay, FiX } from "react-icons/fi";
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
          <p>Grow your tree with GitHub commits or daily check-ins. Tutorials and practice count too.</p>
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
        <figure className="hero-tree">
          <GrowingTree />
          <TreeCaption />
        </figure>
      </main>
      <dialog ref={help} aria-labelledby="help-title">
        <button aria-label="Close" onClick={() => help.current?.close()}><FiX /></button>
        <h2 id="help-title">How it works</h2>
        <p>Start without GitHub or sign in to include commits. Use “I coded today” to log practice and optionally note what you learned. Check-ins stay in this browser.</p>
        <p>Your tree grows once per active day in the last 30 days. A check-in, a commit, or both count as one day. Merged pull requests only appear in your stats.</p>
        <p>Group commits by date or repository, then select a highlighted leaf to see the details.</p>
      </dialog>
    </div>
  );
}

const examples = [
  { name: "Maya", days: 23, commits: 68, improvement: 15 },
  { name: "Eli", days: 18, commits: 42, improvement: 20 },
  { name: "Noor", days: 27, commits: 93, improvement: 8 },
];

function TreeCaption() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const example = examples[index];

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setPaused(motion.matches);
    motion.addEventListener("change", onChange);
    return () => motion.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setIndex(i => (i + 1) % examples.length), 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  return (
    <figcaption>
      <div>
        <strong>{example.name}</strong> · Example · Last 30 days
        <span>{example.days} active days · {example.commits} commits</span>
        <small>+{example.improvement}% coding activity</small>
      </div>
      <button aria-label={paused ? "Play examples" : "Pause examples"} onClick={() => setPaused(!paused)}>
        {paused ? <FiPlay /> : <FiPause />}
      </button>
    </figcaption>
  );
}
