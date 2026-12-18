# Notes for Claude

This project follows https://github.com/wzhang40/workbench/blob/main/PRINCIPLES.md (the `safe-dev-principles` skill). In order of priority: safety, the core function, simplicity, portability. MIT licence. Discuss proposed directions briefly before building, and record decisions in DECISIONS.md and lessons in LESSONS.md.

## This project

- **What it is:** a one-file web page that finds the cheapest sequence of on/off switch flips that makes a goal expression true, within a maximum number of flips, by exact A* search with the h_max estimate. Live at https://wzhang40.github.io/boolean-cost-solver/
- **Files:**
  - `index.html`: the whole tool. Script sections 1 to 8 are the solver (run by the Node tests in a sandbox); section 9 is the page controls.
  - `TUTORIAL.md`: how it works; names functions as `name()`, which a test checks exist
  - `tests/page.test.mjs`: safety rules, the solver against an independent brute-force search, limits at their edges, README and help text against the constants (Node only)
  - `tests/browser.test.mjs`: the page in real browsers (Playwright 1.63.0)
  - `tests/faults.mjs`: puts 9 known faults into a copy of the page and checks the tests fail
  - `tests/page-check.mjs`: copied from wzhang40/workbench tools/page-check, commit ec79e7b (16 December 2026), on 18 December 2026
- **Where to test:** on this project's own test computer and on GitHub's (read results through GitHub's REST API). Don't use the person's own computers or browsers. Locally, `CHROMIUM_PATH=$(which google-chrome) ENGINES=chromium npm run test:browser` if Playwright's browsers can't be downloaded.
- **Before every commit:** `npm test` passes, `node tests/faults.mjs` catches every fault, and `npm run test:browser` passes in every engine available. After editing the script or style block, run `node tests/page-check.mjs index.html --fix-fingerprints`. If a fault's text in `tests/faults.mjs` no longer matches the page, update it.
- **Must stay true:**
  - OPTIMAL and INFEASIBLE agree with brute force; every plan shown is replayed by `verifyPlan` first; a lower bound is never above the true best cost.
  - Nothing typed is ever run as code or turned into HTML; the page loads nothing, sends nothing, saves nothing.
  - The policy keeps `default-src 'none'`, fingerprints only, and `require-trusted-types-for 'script'`.
  - The limits in the script's constants, the page's help text and README's table match (tested), and the README's "What has been checked" table matches what has actually been run.
