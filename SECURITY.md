# Security

The tool is one static web page, `index.html`. It has no server, no accounts, no network access and no stored data. Everything happens in the browser tab.

## What it protects against

- **Hostile or broken input.** The rules and the goal are untrusted text.
  - They are read by a hand-written parser that builds plain data objects and refuses anything it doesn't recognise. Nothing typed is ever run as code: there is no `eval`, no `new Function` and no text passed to `setTimeout` (`parseModel`, `parseExpression`).
  - Every field is checked where it enters: names by a fixed pattern, start values from a fixed list, costs by a fixed pattern and range, thresholds by range.
  - Sizes are capped, so reading can't run away: 200,000 characters each for the rules and the goal, 1,024 tokens and 32 levels of nesting per expression, 128 nodes, thresholds up to 128, costs up to 1,000,000,000.
- **Typed text turned into page content or code.** All text goes onto the page with `textContent` and `createElement`, never as HTML. As a second, independent lock, the Content Security Policy is `default-src 'none'`, allows only this file's own script and style by SHA-256 fingerprint (no `unsafe-inline`), and sets `base-uri 'none'`, `form-action 'none'` and `require-trusted-types-for 'script'`. With Trusted Types, the browser refuses any attempt to turn text into HTML or code. The browser tests check that added code does not run, and that Chrome, Firefox and WebKit (Safari's engine) refuse HTML from text.
- **Data leaving the device.** The script uses no network, storage, clipboard or device feature (checked by `tests/page.test.mjs` and `tests/page-check.mjs`). The policy blocks every connection anyway. The browser tests record every request from a file and from a web server: there is none besides the page itself.
- **Running out of time or memory.** Max Steps (up to 30), the timeout (up to 10 seconds) and Max States (up to 250,000) bound every search. The search tables are allocated once, and take about 26 MB at the largest setting. The search hands control back to the browser about every 16 ms, and the clock is read before every unit of work, so the timeout and the Stop button are kept even on very large models. The page can still pause briefly on such models (up to about 0.3 s in browsers on a deliberately heavy one; see README.md).
- **A wrong answer presented as right.** Every plan is replayed by a separate checker (`verifyPlan`) on the parser's original trees before it is shown. A search stopped early is labelled as such, with a lower bound that tests show is never too high.
- **The build pipeline.** The page has no dependencies. Playwright, used only by the browser tests, is pinned to one version with its checksum in `package-lock.json`. The GitHub Actions are pinned to commit SHAs, run with read-only permissions, don't keep credentials in the checkout, and have time limits.

## What it can't protect against

- **A changed copy of the page.** Anyone who can edit `index.html` can make it do anything, including give wrong answers. Get it from https://wzhang40.github.io/boolean-cost-solver/ or this repository; the CI checks that the live page is byte for byte the committed file.
- **A compromised browser, computer, or browser extension.** Extensions can read and change any page.
- **Browsers without Trusted Types.** Older browsers may not enforce `require-trusted-types-for` (current Chrome, Firefox and WebKit did, in the tests). There, the page's own rule (no HTML from text) and the fingerprint-only script policy still apply.
- **Too little memory.** A device that can't set aside the search tables shows "Could not start the search" instead of an answer.
- **Wrong rules.** The answer is exactly as good as the rules typed in. Decimal costs are added in floating point, so totals can differ from exact arithmetic in the last digits.

## Reporting a problem

Please report security problems privately. On GitHub, open this repository's **Security** tab and choose **Report a vulnerability**. If that option isn't there, open an issue asking for a private contact, and leave out the details of the problem.
