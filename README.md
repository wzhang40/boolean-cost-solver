# Boolean Cost Solver

A one-file web page that finds the **cheapest sequence of switch flips** that makes a goal come true.

You describe a set of on/off switches ("nodes"). For each switch you say what it costs to turn it on and to turn it off, and what must already be true before each flip is allowed. You also give a goal, such as `Y` or `A AND NOT B`. The page then finds the cheapest plan that reaches the goal in at most a set number of flips, and shows it step by step.

**Live:** https://wzhang40.github.io/boolean-cost-solver/ (it also works as a downloaded file, with no internet connection)

- **Exact.** An answer marked OPTIMAL is the cheapest plan within Max Steps. INFEASIBLE means no plan exists within Max Steps. Both were checked against a plain brute-force search on 3,000 random puzzles (see "What has been checked").
- **Checked before it is shown.** Every plan is replayed by a separate checker, step by step, before the page shows it (the VERIFIED badge).
- **Private and offline.** The page loads nothing, sends nothing and saves nothing. Its security policy would block it from doing so.

## What it does

Preset 1, "Reversible Lock", is a small example:

| Node | Starts | Turn on: cost, and what must be true first | Turn off: cost, and what must be true first |
| --- | --- | --- | --- |
| A | off | 2, always | 1, always |
| B | off | 2, if A is on | 10, always |
| C | off | 3, if B is on and A is off | 10, always |
| D | off | 15, always | not allowed |
| Y | off | 1, if (C and A are on) or D is on | not allowed |

The goal is `Y`. Turning on D and then Y works, but costs 16. The cheapest plan costs 11 and takes 6 flips: A on, B on, A off (C needs A off), C on, A on again (Y needs A on), Y on. Set Max Steps to 4 and the 6-flip plan is no longer allowed, so the page answers 16.

## How to use it

1. Press a preset button, or type your own nodes into the big box, one per line:
   `NAME ; START ; COST_ON ; CONDITION_ON ; COST_OFF ; CONDITION_OFF`
   - `START` is `0` or `1` (or `false` or `true`).
   - A cost of `-`, or a blank cost, means that flip is not allowed. A blank condition means `TRUE` (always allowed).
   - Anything after `#` on a line is a comment.
2. Type the goal, for example `Y` or `ATLEAST(2, A, B, C)`.
3. Set **Max Steps** (the most flips a plan may have), the **Timeout** and **Max States** (how much searching to allow).
4. Press **Solve**. Press **Stop** to end a long search.

Conditions and the goal can use `AND` (or `&`, `&&`), `OR` (or `|`, `||`), `XOR` (or `^`), `NOT` (or `!`, `~`), brackets, `TRUE`, `FALSE`, and three counting operators: `ATLEAST(m, ...)`, `ATMOST(m, ...)` and `EXACT(m, ...)`, which are true when at least, at most or exactly `m` of the listed items are true. `NOT` binds tightest, then `AND`, then `XOR`, then `OR`. Node names are case-sensitive; the operator words are not.

What the result means:

| Result | Meaning |
| --- | --- |
| OPTIMAL | The plan shown is the cheapest within Max Steps. |
| INFEASIBLE | No plan reaches the goal within Max Steps. |
| TIMEOUT, LIMIT | The search stopped at the timeout, or at Max States, before finding any plan. |
| SUBOPTIMAL_LIMIT | The search stopped early after finding a plan. The plan works but may not be the cheapest. |
| CANCELLED | You pressed Stop. |

**Lower Bound** is a cost that no plan within Max Steps can beat. When a search stops early, the best possible cost lies between the lower bound and the cost of the plan shown. **Active / Total** counts the nodes that can affect the goal, out of all the nodes; the others are left out of the search.

## Limits

The page refuses anything outside these limits with a message that says which limit was broken. The help text on the page lists them too, and a test checks that both lists match the code.

| Limit | Value | Why |
| --- | --- | --- |
| Nodes | 128 | Each state of the switches is stored in four 32-bit words |
| Rules text, goal text | 200,000 characters each | Keeps reading the input quick |
| Tokens per expression | 1,024 | Bounds the work of reading one condition |
| Nesting per expression | 32 levels | Bounds how deep the reader can go into brackets, `NOT`s and functions |
| Threshold `m` | 0 to 128 | No list can be longer than 128 items, so a larger `m` would mean nothing |
| Cost of one flip | 0 to 1,000,000,000, up to 6 decimal places | Keeps every total far from the number the solver uses for "impossible" |
| Max Steps | 1 to 30 | The step count is stored in 6 bits |
| Timeout | 50 to 10,000 ms | |
| Max States | 1,000 to 250,000 | At 250,000 the search tables take about 26 MB of memory |

Other things to know:

- **A hard puzzle can need more time than the limits allow.** In the worst case, the number of states to search grows exponentially with the number of nodes. The page then stops at the timeout or Max States and says so, with a lower bound.
- **The page can pause briefly on very large models.** It hands control back to the browser about every 16 ms, but one try of a single flip cannot be split, and on a deliberately heavy model (128 nodes whose conditions each name 120 nodes) one try took up to 0.08 s in Node.js, and browsers paused for 0.15 to 0.33 s at a time (Chrome, Firefox and Safari's engine, WebKit).
- **Decimal costs are added in floating point,** so a total can differ from exact arithmetic in the last digits. Whole-number costs are added exactly.
- **OPTIMAL means optimal within Max Steps.** A cheaper plan with more flips may exist; raise Max Steps to look for it.

## What has been checked, and how

Every check here runs on computers anyone can use: this project's own test computer (Linux) and GitHub's, from the tests in `tests/` and the workflow in `.github/workflows/test.yml`. None was run on a personal device.

| Claim | How it is known |
| --- | --- |
| OPTIMAL and INFEASIBLE answers are right | `npm test`: 3,000 random puzzles (2 to 7 nodes, every operator and spelling, random costs, Max Steps 1 to 8) solved by the page and by a plain brute-force search written separately in the test; all 2,040 costs and all 960 "no plan" answers agree |
| The presets' stated answers | `npm test`: Preset 1 costs 11 (16 with Max Steps 4 or 5), Preset 2 costs 9, and the 80-node preset costs 16, which the brute-force search confirms |
| Every plan shown is valid | `npm test`: every plan is replayed by the test's own checker, and the page's checker agrees |
| The lower bound is honest when a search stops early | `npm test`: 320 runs stopped by Max States and 334 stopped by the timeout (110 of them after finding a plan, many in the middle of an expansion, using a test clock) never reported a bound above the true best cost |
| The timeout is kept, and Stop works at once | `npm test`: the heavy 128-node model with a 1,000 ms timeout finished after 1,017 to 1,111 ms in five runs (four on the test computer, one on GitHub); Stop reports within the click. In the browsers below, Stop took 0.06 to 0.24 s, and the longest pause while solving was 0.15 to 0.33 s |
| Every limit is enforced at its exact edge | `npm test` |
| On screen: loads nothing and sends nothing, from a file or a web server, with no errors; the presets, bad input and Stop work | Tested automatically on 18 December 2026 in Chrome for Testing 158 on this project's test computer, and on GitHub in Chrome for Testing 153, Firefox 155 and WebKit 26.6 (Safari's engine); see [Actions](https://github.com/wzhang40/boolean-cost-solver/actions) |
| Typed HTML stays text; added code doesn't run | Tested automatically in the same browsers; all of them also refuse to turn text into HTML (Trusted Types) |
| The tests catch real faults | `node tests/faults.mjs` puts in 9 faults, 5 of them bugs found in earlier versions; all 9 make the tests fail. The random puzzles alone missed one (a state reached again in fewer flips), so a hand-built puzzle now covers it |
| iPhone Lockdown Mode | Only expected: the page uses no WebAssembly, WebGL, web fonts or Web Audio. Not tried on a device |

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole tool: page, styles and script |
| `TUTORIAL.md` | How it works, step by step, how to check it and how to change it |
| `SECURITY.md` | What the page protects against, what it can't, and how to report a problem |
| `DECISIONS.md`, `LESSONS.md` | Why things are the way they are, and what building it taught |
| `tests/page.test.mjs` | Safety rules, the solver against brute force, every limit, and the documents against the code (Node.js only) |
| `tests/browser.test.mjs` | The page in real browsers (Playwright) |
| `tests/faults.mjs` | Puts known faults into a copy of the page to check that the tests catch them |
| `tests/page-check.mjs` | Checks the security policy and risky code; copied from [wzhang40/workbench](https://github.com/wzhang40/workbench/tree/main/tools/page-check) |

## How to edit it

Everything is in `index.html`; there is no build step. TUTORIAL.md explains each part. After editing the `<script>` or `<style>` block, update the security policy's fingerprints, or the browser will refuse to run the changed code:

```bash
node tests/page-check.mjs index.html --fix-fingerprints
```

If you change a limit, change it in the constants at the top of the script, in the page's help text and in the table above; `npm test` fails until all three agree.

## How to test it

You need Node.js 22 or later.

```bash
npm test                       # safety rules, solver, limits, documents (about 15 seconds, no install needed)
node tests/faults.mjs          # checks that the tests catch 9 known faults (about two minutes)
npm ci && npx playwright install
npm run test:browser           # the page in Chromium, Firefox and WebKit
```

To use an installed Chrome instead of Playwright's: `CHROMIUM_PATH=$(which google-chrome) ENGINES=chromium npm run test:browser`. The page itself has no dependencies; Playwright (version 1.63.0, pinned with its checksum in `package-lock.json`) is only for the browser tests.

## Licence

MIT, see [LICENSE](LICENSE).
