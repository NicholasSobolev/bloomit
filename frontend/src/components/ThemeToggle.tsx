import { useTheme } from "next-themes";
import { FiMoon, FiSun } from "react-icons/fi";

export default function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const next = dark ? "light" : "dark";
  const label = `Switch to ${next} mode`;

  return (
    <button className="theme-toggle" aria-label={label} title={label} onClick={() => setTheme(next)}>
      {dark ? <FiSun /> : <FiMoon />}
    </button>
  );
}
