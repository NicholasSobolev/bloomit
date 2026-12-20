import { useEffect, useRef } from "react";
import { generateSkeleton, mulberry32, treeGeometry } from "../utils/sketchUtils";

export default function GrowingTree() {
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
    const leafShape = new Path2D("M0 0 Q-11 -15 0 -30 Q11 -15 0 0");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let start = 0;

    const scale = Math.min(element.width / (right - left), element.height / height);
    ctx.resetTransform();
    ctx.clearRect(0, 0, element.width, element.height);
    ctx.translate((element.width - (left + right) * scale) / 2, element.height - 8 * scale);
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
      if (progress < 1) frame = requestAnimationFrame(draw);
    }

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvas} width={1600} height={1360} className="hero-tree" role="img" aria-label="A fractal tree growing new branches and leaves" />;
}
