// Checks index.html without a browser: its safety rules, the solver against an independent
// brute-force search on thousands of random puzzles, every stated limit, and that README.md and
// TUTORIAL.md still match the code.
// Run from the project folder: npm test  (or: node --test tests/page.test.mjs)
// PAGE=path/to/copy.html checks another copy of the page (used by tests/faults.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { checkPage } from "./page-check.mjs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const html = process.env.PAGE ? readFileSync(process.env.PAGE, "utf8") : read("index.html");
const readme = read("README.md");
const tutorial = read("TUTORIAL.md");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const setting = (name) => Number(script.match(new RegExp(`const ${name} = ([\\de.]+);`))[1]);
const LIMIT = Object.fromEntries(["HARD_MAX_VARS", "HARD_MAX_STEPS", "HARD_MAX_STATES", "HARD_MAX_AST_DEPTH",
  "HARD_MAX_TOKENS", "MAX_INPUT_CHARS", "MAX_COST", "MIN_TIMEOUT_MS", "MAX_TIMEOUT_MS", "MIN_STATES",
  "TIME_SLICE_MS"].map((n) => [n, setting(n)]));

// ---------------------------------------------------------------------------------------------
// The page's solver: sections 1 to 8 of its script, everything before the page controls. It is
// our own code, run in a sandbox that holds only a clock, timers and whatever a test adds.
// ---------------------------------------------------------------------------------------------
const solverCode = script.slice(0, script.lastIndexOf("/* ===", script.indexOf("9. SAFE DOM RENDERING")));
function loadSolver(extra = {}) {
  const ctx = { performance, setTimeout, clearTimeout, ...extra };
  vm.runInNewContext(solverCode + ";globalThis.S = { parseModel, compileModel, startSolver, verifyPlan," +
    " PRESET_1, PRESET_2, build80NodePreset, INF };", ctx);
  return ctx.S;
}
const S = loadSolver();

// Runs the page's solver and resolves with its result (and the parsed model).
function solve(rules, goal, opts = {}, solver = S) {
  return new Promise((resolve) => {
    const raw = solver.parseModel(rules, goal);
    const C = solver.compileModel(raw);
    const o = { maxSteps: 10, timeoutMs: 60000, maxStates: 250000, ...opts };
    solver.startSolver(C, raw, o, () => {}, (res) => resolve({ res, raw }));
  });
}

// ---------------------------------------------------------------------------------------------
// An independent reference. It shares only the parser with the page (the parser has its own
// tests below): its own evaluator, its own plan checker and a plain brute-force search.
// ---------------------------------------------------------------------------------------------
function value(ast, state) {
  if (ast.op === "CONST") return ast.val === 1;
  if (ast.op === "VAR") return state.get(ast.name) === 1;
  if (ast.op === "NOT") return !value(ast.arg, state);
  const n = ast.args.filter((a) => value(a, state)).length;
  switch (ast.op) {
    case "AND": return n === ast.args.length;
    case "OR": return n > 0;
    case "XOR": return n % 2 === 1;
    case "ATLEAST": return n >= ast.m;
    case "ATMOST": return n <= ast.m;
    case "EXACT": return n === ast.m;
  }
  throw new Error("unknown operator " + ast.op);
}

// Replays a plan from the start; returns its total cost, or throws if any step is not allowed.
function replay(raw, steps) {
  const state = new Map(raw.nodes.map((n) => [n.name, n.init]));
  const byName = new Map(raw.nodes.map((n) => [n.name, n]));
  let total = 0;
  for (const s of steps) {
    const nd = byName.get(s.varName), up = state.get(s.varName) === 0;
    const cost = up ? nd.costPos : nd.costNeg, dep = up ? nd.depPosAst : nd.depNegAst;
    assert.ok(cost !== null && value(dep, state), `step ${s.varName} is not allowed`);
    assert.equal(s.toVal, up ? 1 : 0);
    total += cost;
    state.set(s.varName, up ? 1 : 0);
  }
  assert.ok(value(raw.goalAst, state), "the plan does not reach the goal");
  return total;
}

// The cheapest cost of a plan of at most maxSteps flips, or null if there is none: Dijkstra's
// algorithm over (every node's value, steps taken), with no heuristic and no pruning.
function cheapest(raw, maxSteps) {
  const nodes = raw.nodes, heap = [];
  const push = (x) => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  push([0, nodes.map((n) => n.init).join(""), 0]);
  const done = new Set();
  while (heap.length) {
    const [g, bits, d] = pop();
    if (done.has(bits + "@" + d)) continue;
    done.add(bits + "@" + d);
    const state = new Map(nodes.map((n, i) => [n.name, Number(bits[i])]));
    if (value(raw.goalAst, state)) return g;
    if (d === maxSteps) continue;
    nodes.forEach((n, i) => {
      const up = bits[i] === "0", cost = up ? n.costPos : n.costNeg, dep = up ? n.depPosAst : n.depNegAst;
      if (cost !== null && value(dep, state)) push([g + cost, bits.slice(0, i) + (up ? "1" : "0") + bits.slice(i + 1), d + 1]);
    });
  }
  return null;
}

// Random puzzles, the same every run: 2 to 7 nodes, every operator and spelling, random costs.
function randomPuzzles(seed) {
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (xs) => xs[ri(0, xs.length - 1)];
  function expr(names, depth) {
    if (depth <= 0 || rnd() < 0.3) { const r = rnd(); return r < 0.08 ? "TRUE" : r < 0.12 ? "FALSE" : pick(names); }
    const a = () => expr(names, depth - 1);
    const list = () => Array.from({ length: ri(1, 4) }, a);
    switch (ri(0, 7)) {
      case 0: return "(" + a() + pick([" AND ", " && ", " & "]) + a() + ")";
      case 1: return "(" + a() + pick([" OR ", " || ", " | "]) + a() + ")";
      case 2: return pick(["NOT ", "!", "~"]) + a();
      case 3: return "XOR(" + list().join(", ") + ")";
      case 4: { const xs = list(); return "ATLEAST(" + ri(0, xs.length + 1) + ", " + xs.join(", ") + ")"; }
      case 5: { const xs = list(); return "ATMOST(" + ri(0, xs.length) + ", " + xs.join(", ") + ")"; }
      case 6: { const xs = list(); return "EXACT(" + ri(0, xs.length + 1) + ", " + xs.join(", ") + ")"; }
      default: return "(" + a() + " ^ " + a() + ")";
    }
  }
  const cost = () => { const r = rnd(); return r < 0.15 ? "-" : r < 0.25 ? "0" : r < 0.4 ? String(ri(1, 40) / 4) : String(ri(1, 9)); };
  return function next() {
    const names = Array.from({ length: ri(2, 7) }, (_, i) => "V" + i);
    const rules = names.map((n) => [n, ri(0, 1), cost(), expr(names, 2), cost(), expr(names, 2)].join(" ; ")).join("\n");
    return { rules, goal: expr(names, 2), maxSteps: ri(1, 8), ri };
  };
}

// A deliberately heavy model: 128 nodes whose rules each mention 120 nodes, so every new state
// costs a lot of h_max work. Used to check that the page keeps handing control back.
function heavyModel() {
  const names = Array.from({ length: 128 }, (_, i) => "V" + i);
  const big = (k) => "ATLEAST(" + (60 + k % 5) + ", " + names.filter((_, i) => i !== k % 128).slice(0, 120).join(", ") + ")";
  return {
    rules: names.map((n, k) => [n, k % 2, 1 + (k % 7), big(k), 1 + (k % 5), "NOT " + big(k + 1)].join(" ; ")).join("\n"),
    goal: "ATLEAST(100, " + names.join(", ") + ")"
  };
}

// =============================================================================================
// Safety
// =============================================================================================
test("the page passes every page-check rule, with nothing allowed as an exception", () => {
  const failed = checkPage(html, []).filter((r) => !r.ok || r.warning);
  assert.deepEqual(failed, []);
});

test("the security policy has only the standard directives", () => {
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  const directives = policy.split(";").map((d) => d.trim().split(" ")[0]).sort();
  assert.deepEqual(directives, ["base-uri", "default-src", "form-action", "require-trusted-types-for", "script-src", "style-src"]);
});

test("the script uses no network, storage, device or HTML-from-text feature", () => {
  const found = script.match(/fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|clipboard|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|import\(|Worker|navigator\.|window\.open|location\.|history\./g);
  assert.equal(found, null);
});

test("the two text boxes have spell-check, autocomplete, autocorrect and autocapitalize off", () => {
  const boxes = html.match(/<input [^>]*type="text"[^>]*>|<textarea [^>]*>/g);
  assert.equal(boxes.length, 2);
  for (const tag of boxes) for (const a of ['spellcheck="false"', 'autocomplete="off"', 'autocorrect="off"', 'autocapitalize="off"']) assert.ok(tag.includes(a), `${tag} ${a}`);
});

test("the page is plain ASCII", () => {
  assert.equal(/[^\x00-\x7F]/.test(html), false);
});

// =============================================================================================
// The parser
// =============================================================================================
const shape = (src, names = ["A", "B", "C"]) => {
  const raw = S.parseModel(names.map((n) => n + " ; 0 ; 1").join("\n"), src);
  const show = (a) => a.op === "VAR" ? a.name : a.op === "CONST" ? String(a.val) : a.op === "NOT" ? "NOT(" + show(a.arg) + ")"
    : a.op + (a.m !== undefined ? "[" + a.m + "]" : "") + "(" + a.args.map(show).join(",") + ")";
  return show(raw.goalAst);
};

test("operators bind in the documented order: NOT, then AND, then XOR, then OR", () => {
  assert.equal(shape("A OR B AND C"), "OR(A,AND(B,C))");
  assert.equal(shape("A ^ B AND C"), "XOR(A,AND(B,C))");
  assert.equal(shape("A OR B XOR C"), "OR(A,XOR(B,C))");
  assert.equal(shape("NOT A AND B"), "AND(NOT(A),B)");
  assert.equal(shape("(A OR B) AND C"), "AND(OR(A,B),C)");
});

test("every spelling of an operator means the same", () => {
  assert.equal(shape("!A | ~B && C & A || B"), shape("NOT A OR NOT B AND C AND A OR B"));
  assert.equal(shape("xor(A, B, C)"), "XOR(A,B,C)");
  assert.equal(shape("ATLEAST(2, A, B, C)"), "ATLEAST[2](A,B,C)");
  assert.equal(shape("AND(A)"), "A");
  assert.equal(shape(""), "1");
  assert.equal(shape("TRUE AND 0"), "AND(1,0)");
});

test("rule lines use ; between fields, so | and || work inside rules", () => {
  const raw = S.parseModel("A ; 0 ; 1\nB ; 0 ; 1\nY ; 0 ; 1 ; A || B ; 2 ; A | B", "Y");
  assert.deepEqual(JSON.parse(JSON.stringify(raw.nodes[2].depPosAst)), { op: "OR", args: [{ op: "VAR", name: "A" }, { op: "VAR", name: "B" }] });
  assert.equal(raw.nodes[2].costNeg, 2);
});

test("bad rules are refused with a message that names the problem", () => {
  const bad = [
    ["A ; 0 ; 1 ; B", /Unknown node 'B'/],
    ["A ; 0 ; 1\nA ; 1 ; 1", /duplicate node 'A'/],
    ["and ; 0 ; 1", /reserved keyword/],
    ["1A ; 0 ; 1", /invalid node name/],
    ["A ; 2 ; 1", /initial value/],
    ["A ; 0 ; 1 ; A A", /trailing token/],
    ["A ; 0 ; 1 ; (A", /Expected '\)'/],
    ["A ; 0 ; 1 ; A $ A", /Unexpected character/],
    ["A ; 0 ; 1 ; 2", /must be 0 or 1/],
    ["A ; 0 ; 1 ; AND()", /at least 1 argument/],
    ["A", /2 to 6 semicolon-separated fields/],
    ["A ; 0 ; 1 ; TRUE ; 1 ; TRUE ; x", /2 to 6 semicolon-separated fields/],
    ["# only a comment", /No nodes defined/]
  ];
  for (const [rules, message] of bad) assert.throws(() => S.parseModel(rules, "TRUE"), message, rules);
});

// =============================================================================================
// Every stated limit is enforced exactly at its edge
// =============================================================================================
test("limits: nodes, tokens, nesting, thresholds, costs and input size", () => {
  const nodes = (k) => Array.from({ length: k }, (_, i) => "N" + i + " ; 0 ; 1").join("\n");
  assert.equal(S.parseModel(nodes(LIMIT.HARD_MAX_VARS), "N0").nodes.length, 128);
  assert.throws(() => S.parseModel(nodes(LIMIT.HARD_MAX_VARS + 1), "N0"), /maximum node limit \(128\)/);

  const tokens = (k) => Array.from({ length: (k + 1) / 2 }, () => "A").join(" OR ");   // k tokens, k odd
  assert.doesNotThrow(() => S.parseModel("A ; 0 ; 1", "NOT " + tokens(1023)));                   // 1,024 tokens
  assert.throws(() => S.parseModel("A ; 0 ; 1", "NOT NOT " + tokens(1023)), /max token limit \(1024\)/);

  const nest = (k) => "(".repeat(k) + "A" + ")".repeat(k);
  assert.doesNotThrow(() => S.parseModel("A ; 0 ; 1", nest(LIMIT.HARD_MAX_AST_DEPTH)));
  assert.throws(() => S.parseModel("A ; 0 ; 1", nest(LIMIT.HARD_MAX_AST_DEPTH + 1)), /max depth \(32\)/);
  assert.doesNotThrow(() => S.parseModel("A ; 0 ; 1", "NOT ".repeat(32) + "A"));
  assert.throws(() => S.parseModel("A ; 0 ; 1", "NOT ".repeat(33) + "A"), /max depth/);

  assert.doesNotThrow(() => S.parseModel("A ; 0 ; 1", "ATLEAST(128, A)"));
  for (const m of ["129", "4294967296", "99999999999999999999"]) assert.throws(() => S.parseModel("A ; 0 ; 1", `ATMOST(${m}, A)`), /threshold must be a whole number from 0 to 128/);

  for (const c of ["0", "1000000000", "0.000001", "12.5"]) assert.doesNotThrow(() => S.parseModel(`A ; 0 ; ${c}`, "A"), c);
  for (const c of ["1000000000.5", "0.0000001", "1e3", "-1", "Infinity", "0x10", "1,5", " 1 2"]) assert.throws(() => S.parseModel(`A ; 0 ; ${c}`, "A"), /must be '-' or a number from 0 to 1000000000/, c);

  const pad = (k) => "A ; 0 ; 1\n" + "#".repeat(k - 10);
  assert.doesNotThrow(() => S.parseModel(pad(LIMIT.MAX_INPUT_CHARS), "A"));
  assert.throws(() => S.parseModel(pad(LIMIT.MAX_INPUT_CHARS + 1), "A"), /limited to 200000 characters/);
  assert.throws(() => S.parseModel("A ; 0 ; 1", " ".repeat(LIMIT.MAX_INPUT_CHARS) + "A"), /limited to 200000 characters/);
});

test("a run never needs more than about 26 MB of search tables, at the largest Max States", () => {
  let bytes = 0;
  const counted = (T) => class extends T { constructor(n) { super(n); if (typeof n === "number") bytes += this.byteLength; } };
  const S2 = loadSolver({ Uint8Array: counted(Uint8Array), Int32Array: counted(Int32Array), Uint32Array: counted(Uint32Array), Float64Array: counted(Float64Array) });
  const raw = S2.parseModel(S2.PRESET_1, "Y"), C = S2.compileModel(raw);
  bytes = 0;
  const handle = S2.startSolver(C, raw, { maxSteps: 10, timeoutMs: 1000, maxStates: LIMIT.HARD_MAX_STATES }, () => {}, () => {});
  handle.cancel(true);
  assert.equal(Math.round(bytes / 1e6), 26, `${bytes} bytes`);
  assert.match(script, /const HARD_MAX_STATES = 250000; +\/\/ search tables then take about 26 MB/);
  assert.match(readme, /about 26 MB/);
});

// =============================================================================================
// The solver's answers
// =============================================================================================
test("the presets give the costs their comments state", async () => {
  const claim = (text, re) => Number(text.match(re)[1]);
  const p1 = await solve(S.PRESET_1, "Y", { maxSteps: 10 });
  assert.equal(p1.res.status, "OPTIMAL");
  assert.equal(p1.res.cost, claim(S.PRESET_1, /Optimal 6-step path \(cost (\d+)\)/));
  assert.deepEqual(p1.res.steps.map((s) => s.varName + s.fromVal + s.toVal).join(" "), "A01 B01 A10 C01 A01 Y01");
  for (const maxSteps of [4, 5]) {
    const p = await solve(S.PRESET_1, "Y", { maxSteps });
    assert.equal(p.res.cost, claim(S.PRESET_1, /fallback \(cost (\d+)\)/));
  }
  const p2 = await solve(S.PRESET_2, "Y", { maxSteps: 10 });
  assert.equal(p2.res.cost, claim(S.PRESET_2, /6 steps, cost (\d+)/));
  assert.equal(p2.res.steps.length, 6);
  for (const p of [p1, p2]) assert.equal(replay(p.raw, p.res.steps), p.res.cost);
});

test("the 80-node preset's answer, 16, matches an independent brute-force search", async () => {
  const { res, raw } = await solve(S.build80NodePreset(), "Y", { maxSteps: 10, timeoutMs: 1000, maxStates: 150000 });
  assert.equal(res.status, "OPTIMAL");
  assert.equal(res.cost, 16);
  assert.equal(cheapest(raw, 10), 16);
  assert.equal(replay(raw, res.steps), 16);
  assert.equal(raw.nodes.length, 80);
  assert.match(readme, /80-node preset[^\n]*16/);
});

test("a state reached again with fewer flips is expanded again, even after a cheaper visit with more", async () => {
  // State {G on} is reached cheaply in 5 flips (K, L, G, K off, L off: cost 5) or dearly in 3
  // (H, G, H off: cost 11). Z1 to Z3 each need G with H, K and L off. With Max Steps 8 the cheap
  // way fits (cost 8); with 6 only the dear way does (cost 14), even though the search expands
  // {G on} first at 5 flips.
  const rules = [
    "H ; 0 ; 5 ; TRUE ; 5 ; TRUE",
    "K ; 0 ; 1 ; TRUE ; 1 ; TRUE",
    "L ; 0 ; 1 ; K ; 1 ; TRUE",
    "G ; 0 ; 1 ; H OR (K AND L)",
    ...["Z1", "Z2", "Z3"].map((z) => z + " ; 0 ; 1 ; G AND NOT H AND NOT K AND NOT L")
  ].join("\n");
  for (const [maxSteps, cost] of [[8, 8], [7, 14], [6, 14], [5, null]]) {
    const { res, raw } = await solve(rules, "Z1 AND Z2 AND Z3", { maxSteps });
    assert.equal(cheapest(raw, maxSteps), cost, `brute force, Max Steps ${maxSteps}`);
    assert.equal(res.cost, cost, `Max Steps ${maxSteps}`);
    assert.equal(res.status, cost === null ? "INFEASIBLE" : "OPTIMAL");
  }
});

test("3,000 random puzzles: every answer matches brute force, and every plan replays", async (t) => {
  const next = randomPuzzles(20261218);
  let optimal = 0, infeasible = 0, refused = 0;
  for (let i = 0; i < 3000; i++) {
    const p = next();
    let out;
    try { out = await solve(p.rules, p.goal, { maxSteps: p.maxSteps }); } catch (e) { refused++; continue; }
    const truth = cheapest(out.raw, p.maxSteps);
    if (truth === null) {
      assert.equal(out.res.status, "INFEASIBLE", p.rules + "\nGOAL " + p.goal);
      infeasible++;
    } else {
      assert.equal(out.res.status, "OPTIMAL", p.rules + "\nGOAL " + p.goal);
      assert.ok(Math.abs(out.res.cost - truth) < 1e-9, `${out.res.cost} vs ${truth}\n${p.rules}\nGOAL ${p.goal}`);
      assert.ok(out.res.steps.length <= p.maxSteps);
      assert.ok(Math.abs(replay(out.raw, out.res.steps) - out.res.cost) < 1e-9);
      assert.equal(S.verifyPlan(out.raw, out.res.steps, out.res.cost, p.maxSteps).ok, true);
      optimal++;
    }
  }
  t.diagnostic(`${optimal} optimal, ${infeasible} infeasible, ${refused} refused by the parser`);
  assert.equal(refused, 0);
  assert.ok(optimal > 1000 && infeasible > 300);
});

test("runs stopped by Max States: the lower bound is never above the true optimum or the plan found", async (t) => {
  const next = randomPuzzles(7);
  let capped = 0;
  for (let i = 0; i < 6000; i++) {
    const p = next();
    const { res, raw } = await solve(p.rules, p.goal, { maxSteps: p.maxSteps, maxStates: p.ri(1, 12) });
    if (res.status !== "LIMIT" && res.status !== "SUBOPTIMAL_LIMIT") continue;
    capped++;
    const truth = cheapest(raw, p.maxSteps);
    if (truth !== null) assert.ok(res.lowerBound <= truth + 1e-9, `bound ${res.lowerBound} > optimum ${truth}`);
    if (res.cost !== null) {
      assert.ok(res.lowerBound <= res.cost + 1e-9);
      assert.ok(Math.abs(replay(raw, res.steps) - res.cost) < 1e-9);
    }
  }
  t.diagnostic(`${capped} runs hit the cap`);
  assert.ok(capped > 300);
});

test("runs stopped by the timeout, at every point of the search: the bound and the plan stay right", async (t) => {
  // A clock that moves 1 ms each time it is read, so timeouts land at many different points,
  // including in the middle of an expansion.
  let clock = 0;
  const S2 = loadSolver({ performance: { now: () => ++clock } });
  const next = randomPuzzles(99);
  let stopped = 0, midway = 0;
  for (let i = 0; i < 3000; i++) {
    const p = next();
    const { res, raw } = await solve(p.rules, p.goal, { maxSteps: p.maxSteps, timeoutMs: p.ri(2, 30) }, S2);
    if (res.status !== "TIMEOUT" && res.status !== "SUBOPTIMAL_LIMIT") continue;
    stopped++;
    const truth = cheapest(raw, p.maxSteps);
    if (truth !== null) assert.ok(res.lowerBound <= truth + 1e-9, `bound ${res.lowerBound} > optimum ${truth}`);
    if (res.cost !== null) {
      midway++;
      assert.ok(res.lowerBound <= res.cost + 1e-9);
      assert.ok(Math.abs(replay(raw, res.steps) - res.cost) < 1e-9);
    }
  }
  t.diagnostic(`${stopped} runs timed out, ${midway} of them with a plan`);
  assert.ok(stopped > 300 && midway > 80);
});

// =============================================================================================
// Stop, timeout and responsiveness
// =============================================================================================
test("Stop between time slices reports CANCELLED at once, exactly once", async () => {
  const { rules, goal } = heavyModel();
  const raw = S.parseModel(rules, goal), C = S.compileModel(raw);
  let calls = 0, result = null;
  const handle = S.startSolver(C, raw, { maxSteps: 30, timeoutMs: 10000, maxStates: 150000 }, () => {}, (r) => { calls++; result = r; });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(calls, 0, "still running before Stop");
  handle.cancel(false);
  assert.equal(calls, 1, "reported during the Stop click itself");
  assert.equal(result.status, "CANCELLED");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(calls, 1, "and never again");
});

test("a silent cancel (a new Solve replacing a run) stops the run without reporting", async () => {
  const { rules, goal } = heavyModel();
  const raw = S.parseModel(rules, goal), C = S.compileModel(raw);
  let calls = 0;
  const handle = S.startSolver(C, raw, { maxSteps: 30, timeoutMs: 10000, maxStates: 150000 }, () => {}, () => calls++);
  await new Promise((r) => setTimeout(r, 50));
  handle.cancel(true);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(calls, 0);
});

test("on a heavy 128-node model the timeout is kept and the page gets control back often", async (t) => {
  let longest = 0, slices = 0;
  const timedSetTimeout = (fn, ms) => setTimeout(() => { const t0 = performance.now(); fn(); longest = Math.max(longest, performance.now() - t0); slices++; }, ms);
  const S2 = loadSolver({ setTimeout: timedSetTimeout });
  const { rules, goal } = heavyModel();
  const t0 = performance.now();
  const { res } = await solve(rules, goal, { maxSteps: 30, timeoutMs: 1000, maxStates: 150000 }, S2);
  const elapsed = performance.now() - t0;
  t.diagnostic(`finished after ${Math.round(elapsed)} ms for a 1000 ms timeout; ${slices} slices, longest ${Math.round(longest)} ms`);
  assert.equal(res.status, "TIMEOUT");
  assert.ok(elapsed < 1600, `took ${elapsed} ms`);
  assert.ok(longest < 600, `one slice ran ${longest} ms`);
});

// =============================================================================================
// The documents match the code
// =============================================================================================
test("the help text, the setting labels and README's limits table all give the code's limits", () => {
  const help = html.slice(html.indexOf('<div class="help">'), html.indexOf("</div>", html.indexOf('<div class="help">')));
  for (const phrase of [`${LIMIT.HARD_MAX_VARS} nodes`, `${LIMIT.MAX_INPUT_CHARS} characters`, `${LIMIT.HARD_MAX_TOKENS} tokens`,
    `${LIMIT.HARD_MAX_AST_DEPTH} levels of nesting`, `from 0 to ${LIMIT.HARD_MAX_VARS}`, `costs from 0 to ${LIMIT.MAX_COST}, with up to 6 decimal places`]) {
    assert.ok(help.includes(phrase), phrase);
  }
  const field = (id) => html.match(new RegExp(`id="${id}"[^>]*`))[0];
  const range = (id) => [Number(field(id).match(/min="(\d+)"/)[1]), Number(field(id).match(/max="(\d+)"/)[1])];
  assert.deepEqual(range("maxStepsInput"), [1, LIMIT.HARD_MAX_STEPS]);
  assert.deepEqual(range("timeoutInput"), [LIMIT.MIN_TIMEOUT_MS, LIMIT.MAX_TIMEOUT_MS]);
  assert.deepEqual(range("maxStatesInput"), [LIMIT.MIN_STATES, LIMIT.HARD_MAX_STATES]);
  assert.ok(html.includes(`Max Steps (1-${LIMIT.HARD_MAX_STEPS})`));
  assert.ok(html.includes(`Timeout ms (${LIMIT.MIN_TIMEOUT_MS}-${LIMIT.MAX_TIMEOUT_MS})`));
  assert.ok(html.includes(`Max States (${LIMIT.MIN_STATES}-${LIMIT.HARD_MAX_STATES})`));

  const row = (label) => { const m = readme.match(new RegExp(`^\\| ${label} \\| ([^|]+) \\|`, "m")); assert.ok(m, label); return m[1].trim(); };
  assert.equal(row("Nodes"), "128");
  assert.equal(row("Rules text, goal text"), "200,000 characters each");
  assert.equal(row("Tokens per expression"), "1,024");
  assert.equal(row("Nesting per expression"), "32 levels");
  assert.equal(row("Threshold `m`"), "0 to 128");
  assert.equal(row("Cost of one flip"), "0 to 1,000,000,000, up to 6 decimal places");
  assert.equal(row("Max Steps"), "1 to 30");
  assert.equal(row("Timeout"), "50 to 10,000 ms");
  assert.equal(row("Max States"), "1,000 to 250,000");
});

test("every function the tutorial names exists in the page", () => {
  const named = [...new Set([...tutorial.matchAll(/`([A-Za-z]\w+)\(\)`/g)].map((m) => m[1]))];
  assert.ok(named.length >= 10, named.join(", "));
  for (const name of named) assert.ok(new RegExp(`function ${name}\\(`).test(script), name);
});
