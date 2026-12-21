import assert from "node:assert/strict";
import test from "node:test";
import { buildDisplayCommitGroups } from "../src/utils/commitUtils.ts";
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
