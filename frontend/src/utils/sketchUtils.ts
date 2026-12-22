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

// RGB, shared by the landing page and the app.
export const BARK = [144, 85, 38];
export const LEAF_GREENS = [[57, 105, 37], [83, 139, 50], [115, 159, 56], [145, 186, 72], [72, 132, 42]];

// Angles add up at every fork, which would curl outer limbs down to the ground.
// Ease the lean, and shorten limbs as they tip past 50 degrees, to keep a rounded canopy.
const MAX_LEAN = 200;
const MAX_TRIM = 0.5;
// Limbs that would point back at the trunk stop growing instead of bunching up.
const MAX_TURN = 110;
const lean = (angle: number) => MAX_LEAN * Math.tanh(angle / MAX_LEAN);
const reach = (angle: number) => 1 - MAX_TRIM * Math.min(1, Math.max(0, (Math.abs(angle) - 50) / 60));

const LEAFY_BELOW = 0.45;
const LEAF_GAP = 14;

// Turn each leaf a little so neighbours never line up like bristles.
const flutter = (index: number) => (index * 137.5) % 60 - 30;

// Both canvases use the same branch angles, proportions and leaf positions.
export function treeGeometry(skeleton: BranchNode[], baseLength: number, activeDays = 30) {
  // Reveal progressively shorter branches of the same mature skeleton.
  const progress = activeDays / 30;
  const tipLength = baseLength * Math.pow(0.05, progress ** 0.8);
  const branches: BranchSegment[] = [];
  const leaves: LeafNode[] = [];
  // Growing trees have fewer twigs, so give each more side leaves. Mature trees need only a few.
  // The cap keeps young trees from losing a leaf on days without a new twig.
  const sideLeavesPerTwig = Math.min(2, 0.2 + 2.6 * (1 - progress));
  let twigs = 0;
  let sideLeaves = 0;

  function visit(nodes: BranchNode[], len: number, x: number, y: number, totalAngle: number, depth: number) {
    const angle = lean(totalAngle);
    const radians = angle * Math.PI / 180;
    const x2 = x + len * reach(angle) * Math.sin(radians);
    const y2 = y - len * reach(angle) * Math.cos(radians);
    branches.push({ x1: x, y1: y, x2, y2, len, depth });
    const growing = len < tipLength ? [] : nodes.filter(node => Math.abs(totalAngle + node.angle) <= MAX_TURN);
    if (!growing.length) {
      leaves.push({ x: x2, y: y2, angle: angle + flutter(leaves.length), depth });
      twigs++;
      for (const along of [0.6, 0.25, 0.85]) {
        if (sideLeaves + 1 > twigs * sideLeavesPerTwig + 1e-6) break;
        const side = ++sideLeaves % 2 ? 40 : -40;
        leaves.push({ x: x + (x2 - x) * along, y: y + (y2 - y) * along, angle: angle + side + flutter(leaves.length), depth });
      }
      return;
    }
    // Leaf out the smaller limbs too, so the canopy has depth and only the main boughs stay bare.
    if (len < baseLength * LEAFY_BELOW) {
      const count = Math.floor(len / LEAF_GAP);
      for (let i = 1; i <= count; i++) {
        const along = i / (count + 1);
        const side = i % 2 ? 50 : -50;
        leaves.push({ x: x + (x2 - x) * along, y: y + (y2 - y) * along, angle: angle + side + flutter(leaves.length), depth });
      }
    }
    for (const node of growing) {
      visit(node.children, len * node.lengthRatio, x2, y2, totalAngle + node.angle, depth + 1);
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
  // Trace up one side and down the other, pointed at both ends.
  for (let i = 0; i < 16; i++) {
    const along = i <= 8 ? i / 8 : 2 - i / 8;
    target.vertex((i <= 8 ? -22 : 22) * along * (1 - along), -30 * along);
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
