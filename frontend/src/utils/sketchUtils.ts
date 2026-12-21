import type p5 from "p5";
import type { BranchNode, BranchSegment, LeafNode } from "../types/Tree.types";

export function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function generateSkeleton(rng: () => number, currentLen: number, minLen = 10): BranchNode[] {
  if (currentLen <= minLen) return [];
  const leftAngle = -(20 + rng() * 15);
  const rightAngle = 20 + rng() * 15;
  const leftRatio = 0.68 + rng() * 0.18;
  const rightRatio = 0.68 + rng() * 0.18;
  return [
    { angle: leftAngle, lengthRatio: leftRatio, children: generateSkeleton(rng, currentLen * leftRatio, minLen) },
    { angle: rightAngle, lengthRatio: rightRatio, children: generateSkeleton(rng, currentLen * rightRatio, minLen) },
  ];
}

// Both canvases use the same branch angles, proportions and leaf positions.
export function treeGeometry(skeleton: BranchNode[], baseLength: number, activeDays = 30) {
  // Reveal progressively shorter branches of the same mature skeleton.
  const progress = activeDays / 30;
  const tipLength = baseLength * Math.pow(0.05, progress ** 0.8);
  const branches: BranchSegment[] = [];
  const leaves: LeafNode[] = [];

  function visit(nodes: BranchNode[], len: number, x: number, y: number, angle: number, depth: number) {
    const radians = angle * Math.PI / 180;
    const x2 = x + len * Math.sin(radians);
    const y2 = y - len * Math.cos(radians);
    branches.push({ x1: x, y1: y, x2, y2, len, depth });
    if (!nodes.length || len < tipLength) {
      leaves.push({ x: x2, y: y2, angle, depth });
      return;
    }
    for (const node of nodes) {
      visit(node.children, len * node.lengthRatio, x2, y2, angle + node.angle, depth + 1);
    }
  }

  if (activeDays === 0) {
    branches.push({ x1: 0, y1: 0, x2: 0, y2: -24, len: 48, depth: 0 });
  } else {
    visit(skeleton, baseLength, 0, 0, 0, 0);
  }
  return { branches, leaves };
}

export function drawLeaf(target: p5 | p5.Graphics, angleDeg: number, scale: number, r: number, g: number, b: number, alpha: number) {
  target.push();
  target.rotate(angleDeg);
  target.noStroke();
  target.fill(r, g, b, alpha);
  target.scale(scale);
  target.beginShape();
  for (let i = 0; i <= 180; i += 12) {
    const radius = 11 * target.sin(i);
    target.vertex(radius * target.cos(i - 90), -i * 0.17);
  }
  target.endShape(target.CLOSE);
  target.pop();
}

// One leaf represents an active date, even when several commits share it.
export function recordVisit(profile: string, dates: string[]) {
  const key = `bloomit:tree-dates:${profile}`;
  try {
    const saved = localStorage.getItem(key);
    localStorage.setItem(key, JSON.stringify(dates));
    const previous: unknown = JSON.parse(saved ?? "null");
    if (Array.isArray(previous) && previous.every(date => typeof date === "string")) {
      return dates.filter(date => !previous.includes(date));
    }
  } catch {
    // A blocked store or malformed history should never prevent drawing.
  }
  return [];
}
