# Lessons

What this project taught, especially surprises and mistakes. Lessons marked **(general)** are also in https://github.com/wzhang40/workbench/blob/main/LESSONS.md.

## Correctness

- **(general) A field separator must not also be an operator.** Splitting lines at `|` before parsing cut `A || B` into separate fields, and the rule silently lost its OR. Pick a separator the expression language never uses, such as `;`.
- **(general) Typed arrays wrap without warning.** A threshold of 4294967296 stored in an `Int32Array` became 0, so `ATMOST(4294967296, A)` turned into `NOT A`. Check the range before storing a number in a typed array.
- **(general) Keep inputs far from any "infinity" stand-in.** With `INF = 1e300`, costs near 1e300 made solvable puzzles look impossible. Cap inputs well below the stand-in (here at 1e9).
- **A lower bound after an interruption needs care.** A search stopped in the middle of an expansion can still reach states as cheap as the node being expanded, so the heap's smallest value overstated the bound in 230 of 459 stopped runs.

## Responsiveness

- **(general) Checking the clock every N steps only works if every step is quick.** The timeout was checked every 64 expansions; on a heavy model one expansion took 3 seconds, so a 1-second timeout froze the page for 200 seconds. Make long work resumable at its smallest unit and read the clock before each one.
- **(general) A Stop button that cancels the next scheduled step also cancels that step's report.** The first version's Stop cleared the timer whose callback would have said "cancelled", so the page stayed busy forever. Report from the Stop handler itself.

## Testing

- **(general) A clock that advances on every read makes timeouts land everywhere.** Giving the solver a `performance.now()` that adds 1 ms per call stopped runs at hundreds of different points, including mid-expansion, and checked the lower bound at each, with no flaky timing.
- **(general) Test the tests with the bugs you have already fixed.** `tests/faults.mjs` puts five earlier bugs (and four other faults) back into a copy of the page, fixes the copy's fingerprints so only the fault differs, and checks that the tests fail.
- **(general) Random tests can miss a rule that only matters in a rare shape.** Planting a fault in the "settled states" rule showed that 3,000 random puzzles never reached the same state twice in the way that rule protects; a hand-built puzzle now does.
- **Chrome for Testing, launched by Playwright, contacted accounts.google.com** even with `--disable-component-update`. That traffic is the browser's, not the page's; count the page's own requests (Playwright's `request` event) rather than all network traffic.
