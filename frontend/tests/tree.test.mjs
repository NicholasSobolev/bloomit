import assert from "node:assert/strict";
import test from "node:test";
import { buildActiveDays, buildDisplayCommitGroups, describeDay, shortRepository, withDayResult } from "../src/utils/commitUtils.ts";
import { parseGitHubUsername } from "../src/utils/githubProfile.ts";
import { generateSkeleton, hashString, mulberry32, treeGeometry } from "../src/utils/sketchUtils.ts";

const skeletonFor = name => generateSkeleton(mulberry32(hashString(name)), 100);

test("a profile always grows the same tree", () => {
  assert.deepEqual(skeletonFor("fern"), skeletonFor("fern"));
  assert.notDeepEqual(skeletonFor("fern"), skeletonFor("moss"));
});

test("trees start as a bare sprout and never shrink with more active days", () => {
  const skeleton = skeletonFor("fern");
  const sprout = treeGeometry(skeleton, 100, 0);
  assert.equal(sprout.branches.length, 1);
  assert.equal(sprout.leaves.length, 0);
  const sizes = Array.from({ length: 30 }, (_, i) => treeGeometry(skeleton, 100, i + 1).branches.length);
  sizes.reduce((previous, size) => {
    assert.ok(size >= previous);
    return size;
  });
  assert.ok(sizes[29] > sizes[0]);
});

test("growing trees have full canopies and never lose leaves as they grow", () => {
  // The numbered names stall between twigs while young.
  for (const name of ["fern", "moss", "eli", "user0", "user7", "user10"]) {
    // Same skeleton size as the app, so branches keep appearing through day 30.
    const skeleton = generateSkeleton(mulberry32(hashString(name)), 200);
    const days = Array.from({ length: 30 }, (_, i) => {
      const { branches, leaves } = treeGeometry(skeleton, 200, i + 1);
      const forks = new Set(branches.map(({ x1, y1 }) => `${x1},${y1}`));
      const twigs = branches.filter(({ x2, y2 }) => !forks.has(`${x2},${y2}`)).length;
      return { leaves: leaves.length, perTwig: leaves.length / twigs };
    });
    days.reduce((previous, day) => {
      assert.ok(day.leaves >= previous.leaves);
      return day;
    });
    assert.ok(days[17].perTwig > 3);
  }
});

test("mature canopies stay above the first fork", () => {
  for (let i = 0; i < 40; i++) {
    const skeleton = generateSkeleton(mulberry32(hashString(`user${i}`)), 200);
    const { branches, leaves } = treeGeometry(skeleton, 220);
    assert.ok(Math.max(...leaves.map(leaf => leaf.y)) < branches[0].y2);
  }
});

test("repository grouping combines days and puts the newest commit first", () => {
  const commit = (repository, date) => ({ message: date, url: date, repository, timestamp: `${date}T12:00:00Z` });
  const day = (date, commits) => ({ date, count: commits.length, message: date, url: date, commits });
  const days = [
    day("2026-04-01", [commit("moss", "2026-04-01"), commit("fern", "2026-04-01")]),
    day("2026-04-02", [commit("moss", "2026-04-02")]),
  ];
  assert.equal(buildDisplayCommitGroups(days, "date"), days);
  assert.deepEqual(
    buildDisplayCommitGroups(days, "repository").map(({ date, count, message }) => [date, count, message]),
    [["fern", 1, "2026-04-01"], ["moss", 2, "2026-04-02"]],
  );
});

test("profile input accepts usernames and GitHub links only", () => {
  for (const input of ["fern", " @fern ", "github.com/fern", "https://github.com/fern/project?tab=readme"]) {
    assert.equal(parseGitHubUsername(input), "fern");
  }
  for (const input of ["", "-fern", "a".repeat(40), "https://github.com/settings", "https://example.com/fern"]) {
    assert.equal(parseGitHubUsername(input), null);
  }
});

test("every active day gets an entry, and loaded commits merge into it", () => {
  const commit = url => ({ message: url, url, repository: "fern/app" });
  const known = { date: "2026-04-30", count: 1, message: "a", url: "a", commits: [commit("a")] };
  const days = buildActiveDays({
    today: "2026-04-30", dates: new Set(["2026-03-31", "2026-04-02", "2026-04-29"]),
    commitDays: [known], complete: false, contributions: { "2026-04-02": 811 }, checkIns: { "2026-04-29": "Read docs" },
  });
  assert.deepEqual(days.map(day => day.date), ["2026-04-02", "2026-04-29", "2026-04-30"]);
  assert.equal(days[0].contributions, 811);
  assert.match(describeDay(days[0]), /load/);
  assert.equal(describeDay(days[0], "failed"), "Couldn’t load this day’s commits.");
  assert.equal(describeDay(days[1]), "Read docs");

  const merged = withDayResult(days[2], { commits: [commit("a"), commit("b")], partial: false });
  assert.deepEqual([merged.count, merged.pending], [2, false]);
  const empty = withDayResult(days[0], { commits: [], partial: false });
  assert.match(describeDay(empty, { commits: [], partial: false }), /No public commits/);
});

test("only your own repositories lose their owner", () => {
  assert.equal(shortRepository("Fern/app", "fern"), "app");
  assert.equal(shortRepository("fern-labs/app", "fern"), "fern-labs/app");
  assert.equal(shortRepository("fern/app"), "fern/app");
});
