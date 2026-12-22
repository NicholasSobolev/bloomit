import { useEffect, useRef, useState } from "react";
import { FaFire } from "react-icons/fa";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { BARK, LEAF_GREENS, generateSkeleton, hashString, mulberry32, treeGeometry } from "../utils/sketchUtils";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const leafShape = new Path2D("M0 0 Q-11 -15 0 -30 Q11 -15 0 0");

// Like a real profile: the name seeds the tree, active days decide how much of it has grown.
const examples = [
  { name: "Noor", days: 27, streak: 21 },
  { name: "Maya", days: 23, streak: 12 },
  { name: "Eli", days: 18, streak: 9 },
].map(example => {
  const random = mulberry32(hashString(example.name.toLowerCase()));
  const { branches, leaves } = treeGeometry(generateSkeleton(random, 200), 220, example.days);
  const buds = leaves.map(leaf => ({
    ...leaf,
    openAt: leaf.depth + random() * 2,
    color: `rgb(${LEAF_GREENS[Math.floor(random() * LEAF_GREENS.length)]})`,
  }));
  const mature = Math.max(...leaves.map(leaf => leaf.depth)) + 2;
  return { ...example, branches, buds, mature, portrait: `/portraits/${example.name.toLowerCase()}.jpg` };
});

// Every tree shares one scale and trunk position, so the trunk stays put between people.
const everyLeaf = examples.flatMap(example => example.buds);
const halfWidth = Math.max(...everyLeaf.map(leaf => Math.abs(leaf.x))) + 36;
const fullHeight = 36 - Math.min(...everyLeaf.map(leaf => leaf.y));
const trunkOnly = 1;

function drawTree(ctx: CanvasRenderingContext2D, { branches, buds }: typeof examples[number], stage: number) {
  const { width, height } = ctx.canvas;
  const scale = Math.min(width / (halfWidth * 2), height / fullHeight);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(scale, 0, 0, scale, width / 2, height);
  ctx.lineCap = "round";
  ctx.strokeStyle = `rgb(${BARK})`;
  for (const { x1, x2, y1, y2, len, depth } of branches) {
    const length = Math.min(1, stage - depth);
    if (length <= 0) continue;
    ctx.lineWidth = Math.max(1, len * 0.066);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + (x2 - x1) * length, y1 + (y2 - y1) * length);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.8;
  for (const leaf of buds) {
    if (leaf.openAt > stage) continue;
    ctx.save();
    ctx.translate(leaf.x, leaf.y);
    ctx.rotate(leaf.angle * Math.PI / 180);
    ctx.fillStyle = leaf.color;
    ctx.fill(leafShape);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

export default function GrowingTree() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef(0);
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState(0);
  const [auto, setAuto] = useState(!reducedMotion.matches);
  const leaving = target !== index;
  const example = examples[index];

  useEffect(() => {
    for (const { portrait } of examples) new Image().src = portrait;
    const onChange = () => setAuto(!reducedMotion.matches);
    reducedMotion.addEventListener("change", onChange);
    return () => reducedMotion.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!auto || leaving) return;
    const timer = window.setTimeout(() => setTarget((index + 1) % examples.length), 6000);
    return () => window.clearTimeout(timer);
  }, [auto, index, leaving]);

  // Shrink back to the trunk, then change person, so the card and tree always switch together.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const from = stage.current;
    const to = leaving ? trunkOnly : example.mature;
    const duration = leaving ? (auto ? 700 : 350) : from < trunkOnly ? 4000 : 2000;
    let start = 0;
    let frame = requestAnimationFrame(function draw(time) {
      start ||= time;
      const progress = reducedMotion.matches ? 1 : Math.min(1, (time - start) / duration);
      stage.current = from + (to - from) * progress;
      drawTree(ctx, example, stage.current);
      if (progress < 1) {
        frame = requestAnimationFrame(draw);
      } else if (leaving) {
        setIndex(target);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [auto, example, leaving, target]);

  // Choosing a tree ends the automatic tour so it never moves on mid-look.
  function browse(step: number) {
    setAuto(false);
    setTarget((target + step + examples.length) % examples.length);
  }

  return (
    <figure className="hero-tree">
      <canvas ref={canvas} width={1600} height={1360} role="img"
        aria-label={`${example.name}’s example tree, grown from ${example.days} active days in the last 30`} />
      <figcaption aria-live={auto ? "off" : "polite"}>
        <button aria-label="Previous example tree" onClick={() => browse(-1)}><FiChevronLeft /></button>
        <div key={index} className={leaving ? "leaving" : undefined}>
          <img width="44" height="44" src={example.portrait} alt="" />
          <p>
            <strong>{example.name}’s tree</strong>
            <span><FaFire className="streak-flame" aria-hidden /> {example.streak}-day streak</span>
          </p>
        </div>
        <button aria-label="Next example tree" onClick={() => browse(1)}><FiChevronRight /></button>
      </figcaption>
    </figure>
  );
}
