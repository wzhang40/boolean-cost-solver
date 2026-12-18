# How the Boolean Cost Solver works

This guide walks through `index.html` from top to bottom: how it reads your rules, how it searches for the cheapest plan, why the answer can be trusted, and how to check and change it. It needs no background beyond school algebra. Names written like `parseModel()` are functions in the script, so you can search for them.

## 1. The puzzle

Each node is a switch that is either off (0) or on (1). The **state** is the list of all the switches' values. A **flip** changes one switch. It is allowed only when its condition is true in the current state, and it has a cost. A **plan** is a list of flips; its cost is the sum of their costs. The goal is a condition too. The task: among all plans with at most Max Steps flips that end in a state where the goal is true, find the cheapest.

With 5 switches there are 2^5 = 32 states, and you could try them all by hand. With 80 switches there are about 10^24, so the solver has to be clever about which states it looks at. It also has to be honest: when it says a plan is the cheapest, that must be true.

## 2. Reading the rules: `parseModel()`

`parseModel()` splits the text into lines, removes comments (anything after `#`), and splits each line at `;` into up to six fields. It checks every field where it enters:

- the name must be letters, digits and `_`, not start with a digit, not be an operator word, and not be used twice;
- the start value must be `0`, `1`, `false` or `true`;
- each cost must be `-` (not allowed), blank, or a number from 0 to 1,000,000,000 with at most 6 decimal places, checked by a pattern before it is turned into a number (`parseCost()`).

Each condition is read by `parseExpression()`. First `tokenize()` cuts the text into **tokens**: names, numbers, brackets, commas and operators. Then a small **recursive-descent parser** builds a tree. There is one function for each level of priority: `parseOr()` calls `parseXor()`, which calls `parseAnd()`, which calls `parseNot()`, which calls `parsePrimary()`. Because `parseAnd()` is called from inside `parseOr()`, `A OR B AND C` becomes `A OR (B AND C)`: `AND` binds tighter. Brackets go back to the top level by calling `parseOr()` again.

Nothing you type is ever run as code. The parser only builds a tree of plain objects such as `{ op: "AND", args: [...] }`, and refuses anything it doesn't recognise. Limits keep it safe on hostile input: at most 1,024 tokens and 32 levels of nesting per expression (each bracket, `NOT` or function call counts as a level, checked by `checkNesting()`), and at most 200,000 characters of input.

The field separator is `;` because `|` is also an operator (OR). An earlier version split lines at `|`, so `A || B` inside a rule was silently cut into separate fields.

## 3. Keeping only what matters: `compileModel()`

A switch matters only if the goal mentions it, or if a condition of a switch that matters mentions it. `compileModel()` starts from the goal's switches and follows conditions backwards until nothing new is found (`collectVars()` lists the names in a tree). The other switches can never help reach the goal, so they are left out. The page shows this as "Active / Total". In the 80-node preset, only 23 nodes are active.

Then each tree is flattened into a list of simple instructions, children before parents (`emitAst()`). For `A AND NOT B` the list is: read A, read B, NOT of the previous, AND of the two. Working down such a list is fast and needs no recursion.

A state is stored as four 32-bit numbers, one bit per active switch: that is where the 128-node limit comes from. `getBit()` reads one switch.

## 4. Testing a condition in a state: `evalConcrete()`

`createEvaluator()` builds the functions that work on the flattened lists. `evalConcrete()` runs down a list for one state, keeping each instruction's true/false result in a scratch array. `AND` is true when all its inputs are true, `XOR` when an odd number are, and `ATLEAST(m, ...)` when at least `m` are.

## 5. Searching: A* with a step limit

The search is **A\*** ("A star", Hart, Nilsson and Raphael, 1968). It keeps a list of partial plans still to explore, called the **frontier**. For each one it knows:

- `g`, what the plan has cost so far;
- `h`, an estimate of what it will cost at least to reach the goal from there (section 6);
- `f = g + h`, a lower bound on the cost of any finished plan that starts this way.

A* always continues the partial plan with the smallest `f`. The frontier is a **binary heap** (`heapPush()`, `heapPop()`), which finds the smallest `f` quickly. When the plan taken from the heap already reaches the goal, nothing left in the heap can be cheaper, because every `f` in it is a lower bound that is at least as large. So that plan is optimal. This only works if `h` never overestimates. Such an `h` is called **admissible**.

Because Max Steps limits the number of flips, the same switch state reached with fewer flips is worth more: it leaves more flips for later. So a search node is a pair (state, flips used). `getOrAddState()` gives each state a number, and `getOrAddNode()` gives each (state, flips) pair a number. Both use hash tables kept in typed arrays, so memory is fixed in advance: about 26 MB at the largest Max States. Three rules cut the search down without losing the best plan:

1. **Settled states.** If a state was already expanded with no more flips used, expanding it again with more flips can't do better. A* expands in order of `f`, and the state's `h` is the same both times, so the first time also had no higher cost (`stSettledMinDepth`).
2. **Too few flips left.** A second estimate counts the fewest flips still needed (the same method with every cost set to 1). If the flips used plus that number exceed Max Steps, the node is dropped.
3. **No better than the best found.** Once a plan is found (the **incumbent**), anything whose `f` is not below its cost is dropped.

## 6. The estimate: h<sub>max</sub>, `computeHMax()`

The estimate comes from AI planning (Bonet and Geffner, 2001). It solves an easier, **relaxed** version of the puzzle in which a switch, once flipped, counts as both on and off at the same time. Nothing is ever lost, so conditions only get easier to meet. Any real plan also works in the relaxed puzzle, so the relaxed cost can't be higher than the real one.

For every switch value not yet reached, `computeHMax()` works out a cost to reach it in this relaxed world. It starts with the flips allowed right now, then repeatedly takes the cheapest value not yet settled, marks it settled, and updates the switches whose conditions mention it. That is the order of Dijkstra's shortest-path algorithm (1959), generalised by Knuth (1977) to "reach this if those are reached". To cost a condition, `evalRelaxed()` keeps two numbers for every part of it: the cost to make it true, and the cost to make it false.

| Part | Cost to make it true | Cost to make it false |
| --- | --- | --- |
| a switch's value | 0 if it has that value now, otherwise the cost found so far | the same, for the other value |
| `NOT x` | `x`'s cost to be false | `x`'s cost to be true |
| `x AND y` | the larger of the two costs to be true | the smaller of the two costs to be false |
| `x OR y` | the smaller of the two costs to be true | the larger of the two costs to be false |
| `ATLEAST(m, ...)` | the m-th smallest cost to be true (`kthSmallest()`) | the (k-m+1)-th smallest cost to be false, where k items are listed |

`ATMOST`, `EXACT` and `XOR` follow the same idea; the code comments give each rule. Taking the largest of the costs, instead of adding them, is what makes it h<sub>max</sub>: it assumes that everything needed can be reached alongside the most expensive part. That is optimistic, so it never overestimates.

**Example (Preset 1).** At the start, A costs 2 to turn on, B needs A so costs 2 + 2 = 4, and C needs B and "A off" (free, A is off now) so costs max(4, 0) + 3 = 7. "C and A" costs max(7, 2) = 7, D costs 15, so Y costs min(7, 15) + 1 = 8. The real answer is 11: the relaxed world doesn't notice that A must be turned off and on again. The estimate 8 is lower than 11, as it must be. The fewest-flips estimate is 2 (D, then Y).

The estimate is also **consistent**: one flip of cost c lowers it by at most c. That is what makes rule 1 of section 5 safe.

## 7. Staying responsive, stopping, and the lower bound: `stepSlice()`, `finish()`

A web page has one thread: while the script runs, the page can't redraw or respond to clicks. So the search runs in **time slices**. `stepSlice()` works for about 16 ms, then hands control back with `setTimeout` and continues in the next slice. It checks the clock before every unit of work: taking one node off the heap, or trying one flip from the node being expanded. The node being expanded and the next flip to try (`expNode`, `expRule`) are kept between slices, so one expansion can pause part-way. An earlier version checked the clock only every 64 expansions; on a heavy model, one expansion took seconds, and a 1-second timeout froze the page for about 200 seconds.

`finish()` reports the result once. When the search stops early, it also reports a **lower bound** on the best possible cost:

- between expansions, every unexplored plan continues from something in the heap, so the smallest `f` in the heap is a lower bound;
- in the middle of an expansion, the untried flips of the current node may lead somewhere as cheap as that node's own `f`, so that is the bound.

Either way the bound is never higher than the best plan already found. Pressing Stop calls `finish()` straight away; an earlier version cancelled the next slice, which was the one that would have reported, so the page stayed busy forever.

## 8. Checking every answer: `verifyPlan()`

Before a plan is shown, `verifyPlan()` replays it from the start on the original trees from the parser, not on the flattened lists. It uses its own simple evaluator, `evalRawAst()`, and includes the switches that were left out of the search. It checks each flip: the switch had the expected value, the flip is allowed, its condition was true, and its cost. It then checks that the goal is true at the end and that the costs add up to the total reported. A mismatch shows VERIFY FAILED instead of VERIFIED. `reconstructSteps()` builds the plan by following each node's parent back to the start.

## 9. The page

`readSetting()` refuses a setting outside its stated range, rather than quietly changing it. All text is put on the page with `textContent` and `createElement`, never as HTML, so typed `<b>` or `<script>` stays plain text. The security policy at the top of the file allows only this file's own script and style, identified by their SHA-256 fingerprints, and allows no network connection at all. It also turns on Trusted Types, which make the browser refuse any attempt to turn text into HTML or code (current Chrome, Firefox and Safari's engine all did, in the tests).

## 10. How to check it yourself

- **By hand:** work through Preset 1 as in section 6, then press Solve and compare. Try Max Steps 4.
- **With the tests:** `npm test` solves 3,000 random puzzles with the page and with a plain brute-force search written separately in `tests/page.test.mjs` (function `cheapest`), and compares every answer. It also replays every plan with its own checker.
- **Test the tests:** `node tests/faults.mjs` breaks the page in 9 known ways, one at a time, and checks that the tests notice each one.
- **In a browser:** `npm run test:browser` (see README.md).

## 11. How to change it

- **Change a limit:** edit the constant at the top of the script (section 1), the page's help text and the table in README.md. `npm test` checks that the three agree.
- **Add an operator:** add its word to `tokenize()` and to the reserved names in `parseModel()`, parse it in `parsePrimary()`, give it an opcode in `compileModel()`, and handle it in `evalConcrete()`, `evalRelaxed()` and `evalRawAst()`. Its rule in `evalRelaxed()` must never overestimate: for every state where the operator is true, the cost to be true must be no higher than the largest cost among the inputs' actual values in that state. Add it to the random puzzles in `tests/page.test.mjs`, so that brute force checks it.
- **After any edit to the script or styles:** run `node tests/page-check.mjs index.html --fix-fingerprints`, then `npm test`.

## References

- P. E. Hart, N. J. Nilsson and B. Raphael, "A Formal Basis for the Heuristic Determination of Minimum Cost Paths", *IEEE Transactions on Systems Science and Cybernetics* 4(2), 1968. https://doi.org/10.1109/TSSC.1968.300136
- B. Bonet and H. Geffner, "Planning as heuristic search", *Artificial Intelligence* 129, 2001. https://doi.org/10.1016/S0004-3702(01)00108-4
- E. W. Dijkstra, "A note on two problems in connexion with graphs", *Numerische Mathematik* 1, 1959. https://doi.org/10.1007/BF01386390
- D. E. Knuth, "A generalization of Dijkstra's algorithm", *Information Processing Letters* 6(1), 1977. https://doi.org/10.1016/0020-0190(77)90002-3
- W3C, Content Security Policy Level 3. https://www.w3.org/TR/CSP3/
- W3C, Trusted Types. https://www.w3.org/TR/trusted-types/
