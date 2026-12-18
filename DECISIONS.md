# Decisions

Major decisions in this project, newest last. Small, obvious choices don't need an entry. Principles: https://github.com/wzhang40/workbench/blob/main/PRINCIPLES.md

## D1. Keep the existing solver design (2026-12-18)

- **Context:** The page arrived as a working file: an exact A* search over (state, flips used) with the h<sub>max</sub> estimate, a hand-written parser, and a separate plan checker. The question was whether to keep it or replace it with something simpler.
- **Options:** (a) keep it and fix what tests find; (b) replace the search with plain uniform-cost search (no estimate), which is shorter but much slower; (c) rewrite.
- **Decision:** (a). On 3,000 random puzzles it gave exactly the brute-force answers, and its estimate holds up on paper (TUTORIAL.md, section 6). The estimate is what makes the 80-node preset quick (17 expansions).
- **Trade-offs:** The code is longer than a plain search, so the tutorial and the comparison with brute force matter more. Revisit if a simpler method turns out fast enough for the presets.

## D2. Fields separated by `;` (2026-12-18)

- **Context:** The first version separated fields with `|`, which is also an OR operator, so `A || B` inside a rule was silently cut into fields. The second version, made before this repository existed, changed the separator to `;`.
- **Options:** (a) `;`; (b) keep `|` and allow only the word `OR` in rules; (c) quoting or escapes.
- **Decision:** Keep (a). No operator uses `;`, so a rule can never be cut in the wrong place, and every operator works the same in rules and in the goal.
- **Trade-offs:** Rules written for the first version need their `|` changed to `;`.

## D3. An expansion can pause part-way (2026-12-18)

- **Context:** The search read the clock only every 64 expansions. On a model with 128 nodes and long conditions, one expansion took about 3 seconds, so a 1-second timeout froze the page for about 200 seconds.
- **Options:** (a) read the clock after every expansion (still freezes for seconds); (b) cap the total size of all conditions; (c) keep the expansion's place (`expNode`, `expRule`) between time slices, and read the clock before every unit of work.
- **Decision:** (c). It fixes the cause without new limits, and the timeout and Stop now hold on any model within the stated limits.
- **Trade-offs:** About 20 more lines in the search loop. One try of a single flip still can't be split: on a deliberately heavy model it takes up to 0.08 s in Node.js, with pauses up to about 0.3 s in browsers. If slow phones show longer pauses, add (b).

## D4. Refuse out-of-range input; new limits on thresholds, costs and input size (2026-12-18)

- **Context:** `ATMOST(4294967296, A)` was stored in a 32-bit array as `ATMOST(0, A)`, giving wrong answers, and costs near 1e300 (the number the solver uses for "impossible") made solvable puzzles look impossible. The settings were also silently clamped into range.
- **Options:** (a) clamp values into range; (b) refuse them with a message.
- **Decision:** (b): thresholds 0 to 128, costs 0 to 1,000,000,000 with up to 6 decimal places, 200,000 characters each for rules and goal, and settings refused outside the ranges shown beside them.
- **Trade-offs:** A model with larger costs must be rescaled. The limits are far beyond anything that fits within the other limits.

## D5. Strict security policy with fingerprints (2026-12-18)

- **Context:** The page allowed `'unsafe-inline'` script and style, and used `style=` attributes.
- **Options:** (a) keep `'unsafe-inline'`; (b) allow only the page's own blocks by SHA-256 fingerprint, with Trusted Types.
- **Decision:** (b), as in the principles. The `style=` attributes became classes, because the policy blocks them.
- **Trade-offs:** After every edit to the script or style, the fingerprints must be updated (`node tests/page-check.mjs index.html --fix-fingerprints`); the tests fail until they are.

## D6. Browser tests with Playwright, pinned (2026-12-18)

- **Context:** The principles ask for tests in a real browser, offline, with no requests and no console errors.
- **Options:** (a) Playwright, as in sky-fix and other projects; (b) driving Chrome directly through its debugging protocol with no dependency, Chrome only.
- **Decision:** (a), version 1.63.0, pinned with its checksum in `package-lock.json`, used only for tests. It covers Chromium, Firefox and WebKit on GitHub.
- **Trade-offs:** A development dependency, and its browsers are downloaded once. The page itself still has none, and `npm test` needs no install.

## D7. Publish as wzhang40/boolean-cost-solver (2026-12-18)

- **Context:** The owner asked for the page to be put on GitHub.
- **Options:** a public repository with GitHub Pages, as for the other pages, or a private one.
- **Decision:** Public, MIT, Pages from `main`, root folder, listed on https://wzhang40.github.io/.
- **Trade-offs:** Everything in the repository is public, including DECISIONS.md and LESSONS.md.
