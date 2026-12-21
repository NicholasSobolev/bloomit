import { useEffect, useRef, useState } from "react";
import { FiPause, FiPlay } from "react-icons/fi";
import { generateSkeleton, mulberry32, treeGeometry } from "../utils/sketchUtils";

const leafPath = "M0 0 Q-11 -15 0 -30 Q11 -15 0 0";
type LeafPosition = { x: number; y: number; angle: number };

export default function GrowingTree() {
  const [highlights, setHighlights] = useState<LeafPosition[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;

    const random = mulberry32(42);
    const { branches, leaves } = treeGeometry(generateSkeleton(random, 200), 220);
    const depth = Math.max(...leaves.map(leaf => leaf.depth));
    const xs = leaves.map(leaf => leaf.x);
    const left = Math.min(...xs) - 36;
    const right = Math.max(...xs) + 36;
    const height = 48 - Math.min(...leaves.map(leaf => leaf.y));
    const greens = ["#396925", "#538b32", "#739f38", "#91ba48", "#48842a"];
    const buds = leaves.map(leaf => ({
      ...leaf,
      openAt: leaf.depth + random() * 2,
      color: greens[Math.floor(random() * greens.length)],
    }));
    const leafShape = new Path2D(leafPath);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let start = 0;

    const { width: canvasWidth, height: canvasHeight } = element;
    const scale = Math.min(canvasWidth / (right - left), canvasHeight / height);
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.translate((canvasWidth - (left + right) * scale) / 2, canvasHeight - 8 * scale);
    ctx.scale(scale, scale);
    ctx.lineCap = "round";
    ctx.strokeStyle = "#905526";

    // Keep mature branches and leaves on the canvas and paint only new growth.
    let previous = 0;
    function draw(time: number) {
      if (!ctx) return;
      if (!start) start = time;
      const progress = motion.matches ? 1 : Math.min(1, (time - start) / 4000);
      const stage = 0.35 + progress * (depth + 2);
      for (const branch of branches) {
        const length = Math.min(1, stage - branch.depth);
        const from = Math.max(0, previous - branch.depth);
        if (length <= from) continue;
        const { x1, x2, y1, y2, len } = branch;
        ctx.lineWidth = Math.max(1, len * 0.066);
        ctx.beginPath();
        ctx.moveTo(x1 + (x2 - x1) * from, y1 + (y2 - y1) * from);
        ctx.lineTo(x1 + (x2 - x1) * length, y1 + (y2 - y1) * length);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.8;
      for (const leaf of buds) {
        if (leaf.openAt <= previous || leaf.openAt > stage) continue;
        ctx.save();
        ctx.translate(leaf.x, leaf.y);
        ctx.rotate(leaf.angle * Math.PI / 180);
        ctx.fillStyle = leaf.color;
        ctx.fill(leafShape);
        ctx.restore();
      }
      previous = stage;
      ctx.globalAlpha = 1;
      if (progress < 1) {
        frame = requestAnimationFrame(draw);
        return;
      }

      // Anchor highlights to real leaves in the upper canopy, clear of the caption.
      const transform = ctx.getTransform();
      const canopy = buds.map(leaf => {
        const point = transform.transformPoint(leaf);
        return { x: point.x / canvasWidth, y: point.y / canvasHeight, angle: leaf.angle };
      });
      setHighlights(examples.map(({ target }) => {
        const distance = (leaf: LeafPosition) => Math.hypot(leaf.x - target, leaf.y - 0.32);
        return canopy.reduce((best, leaf) => distance(leaf) < distance(best) ? leaf : best);
      }));
    }

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <figure className="hero-tree">
      <canvas ref={canvas} width={1600} height={1360} role="img" aria-label="A fractal tree growing new branches and leaves" />
      {highlights.length > 0 && <TreeCaption highlights={highlights} />}
    </figure>
  );
}

const examples = [
  { name: "Maya", target: 0.28, days: 23, commits: 68, improvement: 15 },
  { name: "Eli", target: 0.53, days: 18, commits: 42, improvement: 20 },
  { name: "Noor", target: 0.76, days: 27, commits: 93, improvement: 8 },
];

function TreeCaption({ highlights }: { highlights: LeafPosition[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const example = examples[index % examples.length];
  const leaf = highlights[index % examples.length];

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setPaused(motion.matches);
    motion.addEventListener("change", onChange);
    return () => motion.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setIndex(i => i + 1), 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  return (
    <>
      {index > 0 && (
        <svg key={index} className="hero-highlight" aria-hidden="true" viewBox="-36 -36 72 72"
          style={{
            left: leaf.x * 100 + "%",
            top: leaf.y * 100 + "%",
            animationPlayState: paused ? "paused" : "running",
          }}>
          <circle r="17" stroke="#f4ffbd" strokeWidth="2" fill="#91ba4855" />
          <path d={leafPath} transform={`rotate(${leaf.angle})`} fill="#b4ff78" />
          <circle r="3.5" fill="#dcffb4" />
        </svg>
      )}
      <figcaption aria-label="Sample coding activity">
        <img width="38" height="38" src={`/portraits/${example.name.toLowerCase()}.jpg`} alt="" />
        <div>
          <strong>{example.name}</strong> · Last 30 days
          <span>{example.days} active days · {example.commits} commits</span>
          <small>+{example.improvement}% coding activity</small>
        </div>
        <button aria-label={paused ? "Play examples" : "Pause examples"} onClick={() => setPaused(!paused)}>
          {paused ? <FiPlay /> : <FiPause />}
        </button>
      </figcaption>
    </>
  );
}
