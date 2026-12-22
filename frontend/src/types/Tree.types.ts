import type { CommitDay } from "../hooks/useCommitData";
import type { DayResults } from "../hooks/useDayCommits";

export type CommitSortMode = "date" | "repository";

export interface Activity {
  userId: string;
  visitProfile?: string;
  today: string;
  activityDates: ReadonlySet<string>;
  streak: number;
  activeDays: number;
  commitDays: CommitDay[];
  commitSortMode: CommitSortMode;
  dayResults: DayResults;
  onLoadDay: (date: string) => void;
  onLoad?: () => void;
}

export interface BranchNode {
  angle: number;
  lengthRatio: number;
  children: BranchNode[];
}

export interface BranchSegment {
  depth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  len: number;
}

export interface LeafNode {
  depth: number;
  x: number;
  y: number;
  angle: number;
}

export interface LeafHit {
  x: number;
  y: number;
  angle: number;
  commit: CommitDay;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
