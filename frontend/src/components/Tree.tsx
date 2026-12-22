import { useEffect, useMemo, useRef, useState } from "react";
import p5 from "p5";
import { Box } from "@chakra-ui/react";
import { dateBefore } from "../utils/activity";
import type { CommitDay } from "../hooks/useCommitData";
import CommitDetailsModal from "./tree/CommitDetailsModal";
import { buildDisplayCommitGroups, describeDay, withDayResult, getSelectedCommitDetails, sortCommitGroupsForSketch } from "../utils/commitUtils";
import { BARK, LEAF_GREENS, drawLeaf, treeGeometry, generateSkeleton, hashString, mulberry32, recordVisit } from "../utils/sketchUtils";
import type { Activity, Bounds, LeafHit } from "../types/Tree.types.ts";

export default function Tree({
  userId,
  visitProfile,
  activityDates,
  today,
  streak,
  activeDays,
  commitDays,
  commitSortMode,
  dayResults,
  onLoadDay,
  onLoad,
}: Activity) {
  const sketchRef = useRef<HTMLDivElement | null>(null);
  const fit = useRef<() => void>(null);
  // Kept in a ref so loading a day redraws the canvas without resetting the camera.
  const results = useRef(dayResults);
  const redraw = useRef<() => void>(null);
  useEffect(() => {
    results.current = dayResults;
    redraw.current?.();
  }, [dayResults]);
  const [selectedCommitDay, setSelectedCommitDay] = useState<CommitDay | null>(null);
  const [canFit, setCanFit] = useState(false);

  const skeleton = useMemo(() => {
    const seed = hashString(userId);
    const rng = mulberry32(seed);
    return generateSkeleton(rng, 200, 10);
  }, [userId]);

  const displayCommitGroups = useMemo<CommitDay[]>(
    () => buildDisplayCommitGroups(commitDays, commitSortMode),
    [commitDays, commitSortMode],
  );

  useEffect(() => {
    let p5Instance: p5 | null = null;
    let resumeTimer: ReturnType<typeof setTimeout> | null = null;
    let loadTimer: ReturnType<typeof setTimeout> | null = null;
    let cycleTimer: ReturnType<typeof setInterval> | null = null;

    const events = new AbortController();
    let observer: ResizeObserver | undefined;
    const sketch = (p: p5) => {
      const baseLen = p.map(activeDays, 0, 30, 42, 220, true);
      // Bark warms with the streak and leaves grow richer with active days.
      const [bR, bG, bB] = [90, 55, 30].map((dull, i) => p.map(streak, 0, 30, dull, BARK[i], true));
      const leafAlpha = p.map(activeDays, 0, 30, 145, 215, true);
      const pickGreen = mulberry32(hashString(userId));
      const [leafR, leafG] = LEAF_GREENS[1];

      const sortedDays = sortCommitGroupsForSketch(displayCommitGroups, commitSortMode);

      const MINI_W = 160;
      const MINI_H = 120;
      const MINI_PAD = 12;
      const MINI_INNER_PAD = 6;
      let minZoom = 1;
      const MAX_ZOOM = 5;
      const LEAF_HOVER_RADIUS = 20;
      const LEAF_CLICK_RADIUS = 28;
      const CYCLE_MS = 4000;
      // Long enough that sweeping across the canopy does not search GitHub for every leaf.
      const LOAD_DELAY_MS = 350;

      const UI_BG = "rgba(3, 10, 10, 0.86)";
      const UI_BG_SOFT = "rgba(3, 10, 10, 0.78)";
      const UI_BORDER = "rgba(112, 142, 136, 0.55)";
      const UI_ACCENT = "rgba(178, 214, 207, 0.86)";
      const UI_TEXT = "#eaf4f2";
      const UI_TEXT_MUTED = "#b4cec9";

      const camera = { x: 0, y: 0, zoom: 1 };
      let fittedCamera = { ...camera };
      const pointer = { x: -1, y: -1 };
      const growing = new Set<number>();
      let growthStart = 0;

      let manualHover: LeafHit | null = null;
      let cycledLeaf: LeafHit | null = null;
      let cycleIndex = -1;

      const { branches, leaves } = treeGeometry(skeleton, baseLen, activeDays);
      // Young trees can have more repositories than branch tips. Fan out
      // additional leaves at the tips so every group remains selectable.
      const tips = leaves.slice();
      for (let i = 0; tips.length && leaves.length < sortedDays.length; i++) {
        const tip = tips[i % tips.length];
        const n = Math.floor(i / tips.length) + 1;
        leaves.push({ ...tip, angle: tip.angle + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 35 });
      }
      const leafColors = leaves.map(() => LEAF_GREENS[Math.floor(pickGreen() * LEAF_GREENS.length)]);
      let commitLeafIndices: number[] = [];
      let commitLeafHits: LeafHit[] = [];
      let tooltipCtaHitbox: { x: number; y: number; w: number; h: number; commit: CommitDay } | null = null;
      let tooltipCtaHovered = false;
      let tooltipBox: { x: number; y: number; w: number; h: number } | null = null;

      let treeBounds: Bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
      let treeBuffer: p5.Graphics | null = null;
      let minimapBuffer: p5.Graphics | null = null;
      let miniScale = 1;
      let miniOffsetX = 0;
      let miniOffsetY = 0;

      const worldToScreen = (wx: number, wy: number) => ({
        x: wx * camera.zoom + p.width / 2 + camera.x,
        y: (wy + p.height / 2) * camera.zoom + p.height / 2 + camera.y,
      });

      const viewportWorldRect = () => {
        const left = (0 - p.width / 2 - camera.x) / camera.zoom;
        const right = (p.width - p.width / 2 - camera.x) / camera.zoom;
        const top = (0 - p.height / 2 - camera.y) / camera.zoom - p.height / 2;
        const bottom = (p.height - p.height / 2 - camera.y) / camera.zoom - p.height / 2;
        return { left, right, top, bottom };
      };

      const requestRedraw = () => {
        p.redraw();
      };

      const isOnScreen = (leaf: LeafHit) => {
        const { x, y } = worldToScreen(leaf.x, leaf.y);
        return x >= 0 && x <= p.width && y >= 0 && y <= p.height;
      };

      // Show only days with public commits to read. Others join once their commits are loaded.
      // Hold the current leaf while the visitor is reading it or busy elsewhere.
      const cycleLeaf = () => {
        const box = tooltipBox;
        const reading = box && pointer.x >= box.x && pointer.x <= box.x + box.w &&
          pointer.y >= box.y && pointer.y <= box.y + box.h;
        if (manualHover || reading || document.hidden || document.querySelector("dialog[open]")) return;
        for (let step = 1; step <= commitLeafHits.length; step++) {
          const index = (cycleIndex + step) % commitLeafHits.length;
          const { commit } = commitLeafHits[index];
          if (!withDayResult(commit, results.current[commit.date]).commits.length) continue;
          if (!isOnScreen(commitLeafHits[index])) continue;
          cycleIndex = index;
          cycledLeaf = commitLeafHits[index];
          requestRedraw();
          return;
        }
      };

      const resetView = () => {
        const { minX, minY, maxX, maxY } = treeBounds;
        const fraction = 0.3 + 0.7 * activeDays / 30;
        minZoom = Math.min(1, fraction * p.width / (maxX - minX), fraction * p.height / (maxY - minY));
        camera.zoom = minZoom;
        camera.x = -(minX + maxX) * minZoom / 2;
        camera.y = -(minY + maxY + p.height) * minZoom / 2;
        fittedCamera = { ...camera };
      };

      const setZoomAtScreenPoint = (targetZoom: number, screenX: number, screenY: number) => {
        const newZoom = p.constrain(targetZoom, minZoom, MAX_ZOOM);
        const wx = (screenX - p.width / 2 - camera.x) / camera.zoom;
        const wy = (screenY - p.height / 2 - camera.y) / camera.zoom;
        camera.x = screenX - p.width / 2 - wx * newZoom;
        camera.y = screenY - p.height / 2 - wy * newZoom;
        camera.zoom = newZoom;
      };

      // Ignore the sub-pixel drift left by zooming in and back out.
      const isFitted = () =>
        camera.zoom <= minZoom * 1.001 &&
        Math.abs(camera.x - fittedCamera.x) < 1 &&
        Math.abs(camera.y - fittedCamera.y) < 1;

      const showMinimap = () => camera.zoom > minZoom && p.width >= 600;

      const minimapRect = () => {
        const x = p.width - MINI_W - MINI_PAD;
        const y = p.height - MINI_H - MINI_PAD;
        return { x, y, w: MINI_W, h: MINI_H };
      };

      const overMinimap = () => {
        const { x, y, w, h } = minimapRect();
        return showMinimap() && pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h;
      };

      const computeBounds = (): Bounds => {
        const pad = 28;
        let minX = 0;
        let maxX = 0;
        let minY = 0;
        let maxY = 0;

        for (const branch of branches) {
          minX = Math.min(minX, branch.x1, branch.x2);
          maxX = Math.max(maxX, branch.x1, branch.x2);
          minY = Math.min(minY, branch.y1, branch.y2);
          maxY = Math.max(maxY, branch.y1, branch.y2);
        }
        for (const leaf of leaves) {
          minX = Math.min(minX, leaf.x - 12);
          maxX = Math.max(maxX, leaf.x + 12);
          minY = Math.min(minY, leaf.y - 12);
          maxY = Math.max(maxY, leaf.y + 12);
        }

        return {
          minX: minX - pad,
          maxX: maxX + pad,
          minY: minY - pad,
          maxY: maxY + pad,
        };
      };

      const buildCommitAssignment = () => {
        const total = leaves.length;
        const numCommits = sortedDays.length;
        commitLeafIndices = new Array(total).fill(-1);
        if (total === 0 || numCommits === 0) return;

        const used = new Set<number>();
        const step = total / numCommits;

        for (let c = 0; c < numCommits; c++) {
          let idx = Math.min(Math.round(c * step + step / 2), total - 1);
          while (used.has(idx) && idx < total - 1) idx += 1;
          while (used.has(idx) && idx > 0) idx -= 1;
          if (used.has(idx)) continue;
          used.add(idx);
          commitLeafIndices[idx] = c;
        }

        commitLeafHits = [];
        for (let i = 0; i < leaves.length; i++) {
          const commitIdx = commitLeafIndices[i];
          if (commitIdx === -1) continue;
          const leaf = leaves[i];
          const hit: LeafHit = {
            x: leaf.x,
            y: leaf.y,
            angle: leaf.angle,
            commit: sortedDays[commitIdx],
          };
          commitLeafHits.push(hit);
        }
      };

      const drawLeafAtIndex = (i: number, target: p5.Graphics | p5, scale = 1) => {
        const leaf = leaves[i];
        const commitIdx = commitLeafIndices[i] ?? -1;
        const isCommitLeaf = commitIdx !== -1;

        target.push();
        target.translate(leaf.x, leaf.y);
        target.scale(scale);

        if (isCommitLeaf) {
          target.noStroke();
          target.fill(leafR, leafG + 40, 80, 35);
          target.circle(0, 0, 30);
        }

        const [red, green, blue] = leafColors[i];
        drawLeaf(
          target,
          leaf.angle,
          isCommitLeaf ? 1.2 : 0.85,
          isCommitLeaf ? 204 : red,
          isCommitLeaf ? 255 : green,
          isCommitLeaf ? 118 : blue,
          isCommitLeaf ? 235 : leafAlpha,
        );

        if (isCommitLeaf) {
          target.noStroke();
          target.fill(160, 240, 120, 200);
          target.circle(0, 0, 5);
        }

        target.pop();
      };

      const drawTreeBuffer = () => {
        const width = Math.max(2, Math.ceil(treeBounds.maxX - treeBounds.minX));
        const height = Math.max(2, Math.ceil(treeBounds.maxY - treeBounds.minY));
        treeBuffer = p.createGraphics(width, height);
        treeBuffer.clear();
        treeBuffer.angleMode(p.DEGREES);
        treeBuffer.push();
        treeBuffer.translate(-treeBounds.minX, -treeBounds.minY);

        for (const branch of branches) {
          treeBuffer.strokeWeight(p.map(branch.len, 10, 220, 1.2, 13, true));
          treeBuffer.stroke(bR, bG, bB);
          treeBuffer.line(branch.x1, branch.y1, branch.x2, branch.y2);
        }

        if (activeDays === 0) {
          treeBuffer.noStroke();
          treeBuffer.fill(leafR, leafG, 43);
          treeBuffer.ellipse(0, -26, 10, 16);
        }

        // Trim the trunk's round end so it meets the ground line.
        const ctx = treeBuffer.drawingContext;
        if (ctx instanceof CanvasRenderingContext2D) ctx.clearRect(-50, 0, 100, 50);

        for (let i = 0; i < leaves.length; i++) {
          if ((commitLeafIndices[i] ?? -1) !== -1) continue;
          if (!growing.has(i)) drawLeafAtIndex(i, treeBuffer);
        }

        for (let i = 0; i < leaves.length; i++) {
          if ((commitLeafIndices[i] ?? -1) === -1) continue;
          if (!growing.has(i)) drawLeafAtIndex(i, treeBuffer);
        }

        treeBuffer.pop();
      };

      const buildMinimapBuffer = () => {
        minimapBuffer = p.createGraphics(MINI_W, MINI_H);
        minimapBuffer.clear();

        const treeW = Math.max(1, treeBounds.maxX - treeBounds.minX);
        const treeH = Math.max(1, treeBounds.maxY - treeBounds.minY);
        miniScale = Math.min(
          (MINI_W - MINI_INNER_PAD * 2) / treeW,
          (MINI_H - MINI_INNER_PAD * 2) / treeH,
        );
        miniOffsetX = (MINI_W - treeW * miniScale) / 2 - treeBounds.minX * miniScale;
        miniOffsetY = (MINI_H - treeH * miniScale) / 2 - treeBounds.minY * miniScale;

        minimapBuffer.push();
        minimapBuffer.translate(miniOffsetX, miniOffsetY);
        minimapBuffer.scale(miniScale);
        minimapBuffer.stroke(bR, bG, bB, 210);

        for (const branch of branches) {
          minimapBuffer.strokeWeight(p.map(branch.len, 10, 220, 0.5, 4, true));
          minimapBuffer.line(branch.x1, branch.y1, branch.x2, branch.y2);
        }

        minimapBuffer.noStroke();
        for (let i = 0; i < leaves.length; i++) {
          const leaf = leaves[i];
          const isCommitLeaf = (commitLeafIndices[i] ?? -1) !== -1;
          if (isCommitLeaf) continue;
          minimapBuffer.fill(90, 145, 80, 180);
          minimapBuffer.circle(leaf.x, leaf.y, 5);
        }

        for (let i = 0; i < leaves.length; i++) {
          const leaf = leaves[i];
          const isCommitLeaf = (commitLeafIndices[i] ?? -1) !== -1;
          if (!isCommitLeaf) continue;
          minimapBuffer.fill(120, 190, 95, 200);
          minimapBuffer.circle(leaf.x, leaf.y, 7);
        }
        minimapBuffer.pop();
      };

      const rebuildCaches = () => {
        treeBounds = computeBounds();
        resetView();
        buildCommitAssignment();
        if (visitProfile) {
          const firstDay = dateBefore(today, 29);
          const dates = [...activityDates].filter(date => date >= firstDay && date <= today);
          const added = recordVisit(visitProfile, dates);
          if (commitSortMode === "date" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
            commitLeafIndices.forEach((group, index) => {
              if (group >= 0 && added.includes(sortedDays[group].date)) growing.add(index);
            });
          }
        }
        drawTreeBuffer();
        buildMinimapBuffer();
      };

      const drawActiveLeafOverlay = (leaf: LeafHit) => {
        p.push();
        p.translate(leaf.x, leaf.y);
        p.stroke("#f4ffbd");
        p.strokeWeight(2 / camera.zoom);
        p.fill(leafR, leafG + 40, 80, 85);
        p.circle(0, 0, 34);
        drawLeaf(p, leaf.angle, 1.5, 180, 255, 120, 255);
        p.fill(220, 255, 180, 255);
        p.circle(0, 0, 7);
        p.pop();
      };

      const drawTooltip = (leaf: LeafHit) => {
        const s = worldToScreen(leaf.x, leaf.y);
        const result = results.current[leaf.commit.date];
        const commit = withDayResult(leaf.commit, result);
        const boxW = Math.max(220, Math.min(300, p.width - 16));
        const pad = 10;
        const lineH = 20;
        const ctaGap = 12;
        const ctaLineH = 16;

        const wrapLine = (text: string, maxWidth: number): string[] => {
          if (!text) return [""];
          const words = text.split(/\s+/);
          const wrapped: string[] = [];
          let current = "";

          for (const word of words) {
            const next = current ? `${current} ${word}` : word;
            if (p.textWidth(next) <= maxWidth) {
              current = next;
            } else {
              if (current) wrapped.push(current);
              current = "";
              for (const char of word) {
                if (p.textWidth(current + char) > maxWidth) {
                  wrapped.push(current);
                  current = "";
                }
                current += char;
              }
            }
          }

          if (current) wrapped.push(current);
          return wrapped.length ? wrapped : [""];
        };

        p.textSize(14);
        const previewMessage = commit.commits[0]?.message || commit.message || describeDay(commit, result);
        const total = commit.contributions;
        const count = commit.pending && total !== undefined
          ? `${total.toLocaleString()} contribution${total === 1 ? "" : "s"}`
          : commit.count ? `${commit.count}${commit.pending ? "+" : ""} commit${commit.count > 1 ? "s" : ""}` : "active day";
        let title = commit.date;
        while (title.length && p.textWidth(`${title}… · ${count}`) > boxW - pad * 2) {
          title = title.slice(0, -1);
        }
        const headerLine = `${title}${title === commit.date ? "" : "…"} · ${count}`;
        const wrappedMessageLines = wrapLine(previewMessage, boxW - pad * 2);
        const ctaLine = commit.count > 1 || commit.pending ? "Click to view all commits" : "Click to view details";
        const maxBoxH = Math.min(160, Math.max(120, p.height - 16));
        const maxMessageLines = Math.max(1, Math.floor((maxBoxH - pad * 2 - lineH - ctaGap - ctaLineH) / lineH));
        const messageLines = wrappedMessageLines.slice(0, maxMessageLines);

        if (wrappedMessageLines.length > maxMessageLines) {
          const lastIndex = messageLines.length - 1;
          const ellipsis = "...";
          let lastLine = messageLines[lastIndex] ?? "";
          while (lastLine.length > 0 && p.textWidth(`${lastLine}${ellipsis}`) > boxW - pad * 2) {
            lastLine = lastLine.slice(0, -1);
          }
          messageLines[lastIndex] = `${lastLine}${ellipsis}`;
        }

        const boxH = pad * 2 + lineH * (1 + messageLines.length) + ctaGap + ctaLineH;
        const goLeft = s.x > p.width / 2;
        const lineEndX = goLeft ? s.x - 30 : s.x + 30;
        const ty = p.constrain(s.y - boxH / 2, 4, p.height - boxH - 4);
        const preferredTx = goLeft ? lineEndX - boxW : lineEndX;
        const tx = p.constrain(preferredTx, 8, p.width - boxW - 8);

        tooltipBox = { x: tx, y: ty, w: boxW, h: boxH };

        p.stroke(UI_ACCENT);
        p.strokeWeight(1.2);
        p.line(s.x, s.y, lineEndX, ty + boxH / 2);

        p.noStroke();
        p.fill(UI_BG);
        p.rect(tx, ty, boxW, boxH, 6);

        p.noFill();
        p.stroke(UI_BORDER);
        p.strokeWeight(1);
        p.rect(tx, ty, boxW, boxH, 6);

        p.noStroke();
        p.textAlign(p.LEFT, p.TOP);
        p.fill(UI_TEXT);
        p.text(headerLine, tx + pad, ty + pad);

        p.fill(UI_TEXT_MUTED);
        messageLines.forEach((line, i) => {
          p.text(line, tx + pad, ty + pad + lineH * (i + 1));
        });

        const ctaY = ty + boxH - pad - ctaLineH;
        p.stroke("rgba(112, 142, 136, 0.6)");
        p.strokeWeight(1);
        p.line(tx + pad, ctaY - ctaGap, tx + boxW - pad, ctaY - ctaGap);

        p.noStroke();
        p.textSize(12);
        const ctaTextW = p.textWidth(ctaLine);
        const ctaX = tx + pad;
        const ctaHoveredNow =
          pointer.x >= ctaX &&
          pointer.x <= ctaX + ctaTextW &&
          pointer.y >= ctaY &&
          pointer.y <= ctaY + ctaLineH;
        p.fill(ctaHoveredNow ? UI_TEXT : UI_ACCENT);
        p.text(ctaLine, ctaX, ctaY);

        if (ctaHoveredNow) {
          p.stroke("rgba(234, 244, 242, 0.5)");
          p.strokeWeight(1);
          p.line(ctaX, ctaY + ctaLineH - 3, ctaX + ctaTextW, ctaY + ctaLineH - 3);
          p.noStroke();
        }

        tooltipCtaHitbox = {
          x: ctaX,
          y: ctaY,
          w: ctaTextW,
          h: ctaLineH,
          commit,
        };
        tooltipCtaHovered = ctaHoveredNow;
      };

      const openCommitDetailsWindow = (commitDay: CommitDay) => {
        setSelectedCommitDay(commitDay);
        if (commitDay.pending) onLoadDay(commitDay.date);
      };

      const drawMinimap = () => {
        const mini = minimapRect();
        const mx = mini.x;
        const my = mini.y;

        p.noStroke();
        p.fill(UI_BG_SOFT);
        p.rect(mx, my, MINI_W, MINI_H, 6);

        if (minimapBuffer) p.image(minimapBuffer, mx, my);

        p.noFill();
        p.stroke(UI_BORDER);
        p.strokeWeight(1);
        p.rect(mx, my, MINI_W, MINI_H, 6);

        const vis = viewportWorldRect();
        const rx = mx + vis.left * miniScale + miniOffsetX;
        const ry = my + vis.top * miniScale + miniOffsetY;
        const rw = (vis.right - vis.left) * miniScale;
        const rh = (vis.bottom - vis.top) * miniScale;

        p.noFill();
        p.stroke(UI_ACCENT);
        p.strokeWeight(1.2);
        const left = Math.max(rx, mx);
        const top = Math.max(ry, my);
        const right = Math.min(rx + rw, mx + MINI_W);
        const bottom = Math.min(ry + rh, my + MINI_H);
        if (right > left && bottom > top) p.rect(left, top, right - left, bottom - top, 2);
      };

      const drawSky = () => {
        const hour = new Date().getHours();
        const color = hour < 6 || hour >= 20 ? "#455994" : hour < 9 || hour >= 17 ? "#e69a65" : "#74baca";
        const ctx = p.drawingContext;
        if (!(ctx instanceof CanvasRenderingContext2D)) return;
        const ground = worldToScreen(0, 0).y;
        const sky = ctx.createLinearGradient(0, 0, 0, Math.max(1, ground));
        sky.addColorStop(0, color + "24");
        sky.addColorStop(1, color + "00");
        ctx.save();
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, p.width, p.height);
        ctx.restore();
        p.stroke("rgba(137, 131, 116, 0.5)");
        p.strokeWeight(1);
        p.line(0, ground, p.width, ground);
      };

      const drawScene = () => {
        p.clear();
        drawSky();
        tooltipCtaHitbox = null;
        tooltipCtaHovered = false;
        tooltipBox = null;
        const activeLeaf = manualHover ??
          (cycledLeaf && isOnScreen(cycledLeaf) ? cycledLeaf : null);

        p.push();
        p.translate(p.width / 2 + camera.x, p.height / 2 + camera.y);
        p.scale(camera.zoom);
        p.translate(0, p.height / 2);

        if (treeBuffer) {
          p.image(treeBuffer, treeBounds.minX, treeBounds.minY);
        }

        if (growing.size && treeBuffer) {
          const progress = Math.min(1, (performance.now() - growthStart) / 750);
          for (const index of growing) drawLeafAtIndex(index, p, 1 - (1 - progress) ** 3);
          if (progress === 1) {
            treeBuffer.push();
            treeBuffer.translate(-treeBounds.minX, -treeBounds.minY);
            for (const index of growing) drawLeafAtIndex(index, treeBuffer);
            treeBuffer.pop();
            growing.clear();
            p.noLoop();
          }
        }
        if (activeLeaf) drawActiveLeafOverlay(activeLeaf);
        p.pop();

        if (activeLeaf) drawTooltip(activeLeaf);
        if (showMinimap()) drawMinimap();
        setCanFit(!isFitted());
      };

      p.setup = () => {
        if (!sketchRef.current || events.signal.aborted) return;
        const renderer = p.createCanvas(sketchRef.current.offsetWidth, sketchRef.current.offsetHeight);
        observer = new ResizeObserver(([entry]) => {
          const { width, height } = entry.contentRect;
          if (!width || !height || (p.width === Math.floor(width) && p.height === Math.floor(height))) return;
          p.resizeCanvas(Math.floor(width), Math.floor(height), true);
          resetView();
          requestRedraw();
        });
        observer.observe(sketchRef.current);
        p.angleMode(p.DEGREES);
        rebuildCaches();

        bindPointers(renderer.elt);
        fit.current = () => {
          manualHover = null;
          resetView();
          requestRedraw();
        };
        redraw.current = requestRedraw;
        growthStart = performance.now();
        if (!growing.size) p.noLoop();
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
          if (!growing.size) cycleLeaf();
          cycleTimer = setInterval(cycleLeaf, CYCLE_MS);
        }
        onLoad?.();
      };

      p.draw = drawScene;

      // Measure distance to the leaf's midrib, including the tip when zoomed in.
      const leafAtPointer = (radius: number) => {
        let closest: LeafHit | null = null;
        for (const hit of commitLeafHits) {
          const base = worldToScreen(hit.x, hit.y);
          const dx = p.sin(hit.angle);
          const dy = -p.cos(hit.angle);
          const along = (pointer.x - base.x) * dx + (pointer.y - base.y) * dy;
          const offset = p.constrain(along, 0, 36 * camera.zoom);
          const distance = p.dist(pointer.x, pointer.y, base.x + dx * offset, base.y + dy * offset);
          if (distance < radius) {
            radius = distance;
            closest = hit;
          }
        }
        return closest;
      };

      const loadHoveredDay = () => {
        if (loadTimer) clearTimeout(loadTimer);
        const day = manualHover?.commit;
        if (!day?.pending || day.commits.length) return;
        loadTimer = setTimeout(() => {
          if (manualHover?.commit === day) onLoadDay(day.date);
        }, LOAD_DELAY_MS);
      };

      const hover = () => {
        if (overMinimap()) {
          p.cursor(p.HAND);
          if (manualHover) {
            manualHover = null;
            requestRedraw();
          }
          return;
        }
        const found = leafAtPointer(LEAF_HOVER_RADIUS);

        const previous = manualHover;
        const changed = manualHover !== found;

        const ctaHoveredNow =
          !!tooltipCtaHitbox &&
          pointer.x >= tooltipCtaHitbox.x &&
          pointer.x <= tooltipCtaHitbox.x + tooltipCtaHitbox.w &&
          pointer.y >= tooltipCtaHitbox.y &&
          pointer.y <= tooltipCtaHitbox.y + tooltipCtaHitbox.h;
        const ctaHoverChanged = ctaHoveredNow !== tooltipCtaHovered;
        tooltipCtaHovered = ctaHoveredNow;

        if (found || ctaHoveredNow) {
          if (resumeTimer) {
            clearTimeout(resumeTimer);
            resumeTimer = null;
          }
          manualHover = found ?? manualHover ?? cycledLeaf;
        } else if (manualHover && !resumeTimer) {
          resumeTimer = setTimeout(() => {
            manualHover = null;
            resumeTimer = null;
            requestRedraw();
          }, 2000);
        }

        if (manualHover !== previous) loadHoveredDay();
        if ((changed && found) || ctaHoverChanged) requestRedraw();

        if (ctaHoveredNow || found) {
          p.cursor(p.HAND);
        } else {
          p.cursor(p.ARROW);
        }
      };

      const bindPointers = (canvas: HTMLCanvasElement) => {
        const { signal } = events;
        const points = new Map<number, { x: number; y: number }>();
        let start = { x: 0, y: 0 };
        let moved = false;
        const locate = (event: PointerEvent) => {
          pointer.x = event.offsetX;
          pointer.y = event.offsetY;
        };
        canvas.addEventListener("wheel", event => {
          event.preventDefault();
          manualHover = null;
          setZoomAtScreenPoint(camera.zoom * (event.deltaY < 0 ? 1.1 : 0.9), event.offsetX, event.offsetY);
          requestRedraw();
        }, { passive: false, signal });
        canvas.addEventListener("pointerdown", event => {
          if (event.button !== 0) return;
          locate(event);
          canvas.setPointerCapture(event.pointerId);
          points.set(event.pointerId, { ...pointer });
          start = { ...pointer };
          moved = points.size > 1;
        }, { signal });
        canvas.addEventListener("pointermove", event => {
          locate(event);
          const last = points.get(event.pointerId);
          if (!last) {
            if (event.pointerType === "mouse") hover();
            return;
          }
          if (!moved && Math.hypot(pointer.x - start.x, pointer.y - start.y) < 5) return;
          moved = true;
          manualHover = null;
          const other = [...points.values()].find(point => point !== last);
          if (other) {
            const before = Math.hypot(last.x - other.x, last.y - other.y);
            const after = Math.hypot(pointer.x - other.x, pointer.y - other.y);
            if (before) setZoomAtScreenPoint(camera.zoom * after / before, other.x, other.y);
          } else {
            camera.x += pointer.x - last.x;
            camera.y += pointer.y - last.y;
          }
          points.set(event.pointerId, { ...pointer });
          requestRedraw();
        }, { signal });
        canvas.addEventListener("pointerup", event => {
          if (!points.delete(event.pointerId) || moved) return;
          locate(event);
          if (overMinimap()) {
            const mini = minimapRect();
            camera.x = -(pointer.x - mini.x - miniOffsetX) / miniScale * camera.zoom;
            camera.y = -((pointer.y - mini.y - miniOffsetY) / miniScale + p.height / 2) * camera.zoom;
            manualHover = null;
            requestRedraw();
            return;
          }
          const box = tooltipCtaHitbox;
          if (box && pointer.x >= box.x && pointer.x <= box.x + box.w &&
              pointer.y >= box.y && pointer.y <= box.y + box.h) {
            openCommitDetailsWindow(box.commit);
            return;
          }
          const hit = leafAtPointer(LEAF_CLICK_RADIUS);
          if (hit) openCommitDetailsWindow(hit.commit);
        }, { signal });
        canvas.addEventListener("lostpointercapture", event => points.delete(event.pointerId), { signal });
        canvas.addEventListener("pointerleave", () => {
          pointer.x = pointer.y = -1;
          if (!manualHover) return;
          manualHover = null;
          requestRedraw();
        }, { signal });
      };
    };

    // Skip the discarded Strict Mode mount before p5 starts its async setup.
    queueMicrotask(() => {
      if (!events.signal.aborted && sketchRef.current) {
        p5Instance = new p5(sketch, sketchRef.current);
      }
    });

    return () => {
      observer?.disconnect();
      p5Instance?.remove();
      p5Instance = null;
      events.abort();
      fit.current = null;
      redraw.current = null;
      if (loadTimer) clearTimeout(loadTimer);
      if (resumeTimer) clearTimeout(resumeTimer);
      if (cycleTimer) clearInterval(cycleTimer);
    };
  }, [
    activityDates,
    today,
    visitProfile,
    userId,
    commitDays,
    skeleton,
    streak,
    activeDays,
    displayCommitGroups,
    commitSortMode,
    onLoadDay,
    onLoad,
  ]);

  const selectedResult = selectedCommitDay ? dayResults[selectedCommitDay.date] : undefined;
  const shownDay = selectedCommitDay && withDayResult(selectedCommitDay, selectedResult);

  return (
    <>
      <Box
        key={commitSortMode}
        ref={sketchRef}
        w="100%"
        h="100%"
        position="absolute"
        top={0}
        left={0}
        overflow="hidden"
      />

      {canFit && <button className="fit" onClick={() => fit.current?.()}>Show full tree</button>}

      <CommitDetailsModal
        selectedCommitDay={shownDay}
        selectedCommitDetails={getSelectedCommitDetails(shownDay)}
        status={shownDay ? describeDay(shownDay, selectedResult) : undefined}
        onRetry={shownDay && selectedResult === "failed" ? () => onLoadDay(shownDay.date) : undefined}
        onClose={() => setSelectedCommitDay(null)}
      />
    </>
  );
}
