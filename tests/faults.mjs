// Tests the tests: puts one known fault at a time into a copy of index.html and checks that
// `node --test tests/page.test.mjs` then fails. Several faults are bugs found in earlier versions.
// Run from the project folder: node tests/faults.mjs   (about two minutes)
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const page = readFileSync(join(root, "index.html"), "utf8");

// [what the fault is, exact text to find (once), replacement]
const FAULTS = [
  ["h_max overestimates: AND adds its inputs instead of taking the largest",
    "if (exprD1[cid] > mx1) mx1 = exprD1[cid];", "mx1 += exprD1[cid];"],
  ["the search stops one cost unit too early",
    "if (bestGoalNode !== -1 && item.f >= bestGoalG - EPS) {", "if (bestGoalNode !== -1 && item.f + 1 >= bestGoalG - EPS) {"],
  ["a state expanded deeper blocks the same state reached in fewer steps",
    "if (depth >= stSettledMinDepth[curSt]) {", "if (stSettledMinDepth[curSt] !== 255) {"],
  ["(earlier bug) the lower bound ignores an expansion stopped part-way",
    "else if (expNode !== -1 || heapSize === 0) lb", "else if (heapSize === 0) lb"],
  ["(earlier bug) Stop never reports, so the page stays busy",
    "if (!silent && !finished) {", "if (false) {"],
  ["(earlier bug) the clock is read only every 64 expansions",
    "const now = performance.now();\n      if (now - t0 >= timeoutMs) {",
    "const now = (expanded & 63) === 0 && expNode === -1 ? performance.now() : sliceStart;\n      if (now - t0 >= timeoutMs) {"],
  ["(earlier bug) no limit on ATLEAST/ATMOST/EXACT thresholds",
    "if (m > HARD_MAX_VARS) {", "if (false) {"],
  ["(earlier bug) no upper limit on costs",
    "if (!(v <= MAX_COST)) {", "if (!(v <= Infinity)) {"],
  ["XOR's relaxed parity is swapped",
    "if (parity === 1) { exprD1[i] = baseMax; exprD0[i] = altMax; }", "if (parity === 0) { exprD1[i] = baseMax; exprD0[i] = altMax; }"]
];

const dir = mkdtempSync(join(tmpdir(), "faults-"));
let missed = 0;
try {
  for (const [name, find, replace] of FAULTS) {
    if (page.split(find).length !== 2) throw new Error("fault text not found exactly once: " + find);
    const copy = join(dir, "index.html");
    writeFileSync(copy, page.replace(find, replace));
    // Give the faulty copy correct fingerprints, so only the fault itself can fail the tests.
    spawnSync(process.execPath, [join(root, "tests/page-check.mjs"), copy, "--fix-fingerprints"], { encoding: "utf8" });
    const run = spawnSync(process.execPath, ["--test", "--test-timeout=120000", join(root, "tests/page.test.mjs")],
      { cwd: root, env: { ...process.env, PAGE: copy }, encoding: "utf8", timeout: 600000 });
    const failed = [...run.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
    if (failed.length === 0) missed++;
    console.log((failed.length ? "caught  " : "MISSED  ") + name + (failed.length ? "\n          by: " + failed.join("\n              ") : ""));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${FAULTS.length - missed} of ${FAULTS.length} faults caught`);
process.exitCode = missed ? 1 : 0;
