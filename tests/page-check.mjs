// page-check: safety checks for a single-file web page, using only Node.js.
//
//   node page-check.mjs index.html                     check the page
//   node page-check.mjs index.html --allow=fetch,storage
//                                                      also allow the named rules
//   node page-check.mjs index.html --fix-fingerprints  write the current script
//                                                      and style fingerprints into
//                                                      the page's security policy
//
// Exit code: 0 if every check passes, 1 if any fails, 2 if the page can't be read.
// The same checks can be called from a test: import { checkPage } from './page-check.mjs'.
//
// What it checks, and why, is in README.md next to this file.

import fs from 'node:fs';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------
// 1. Find the inline <script> and <style> blocks.
// We walk through the file in order, skipping HTML comments, so a comment that
// merely mentions "<script>" is never mistaken for a real block.
// ---------------------------------------------------------------------------
export function findBlocks(html) {
  const blocks = [];
  let i = 0;
  while (i < html.length) {
    const next = html.slice(i).search(/<!--|<script\b|<style\b/i);
    if (next === -1) break;
    const start = i + next;
    if (html.startsWith('<!--', start)) {                  // a comment: skip to its end
      const end = html.indexOf('-->', start + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    const tag = /^<style/i.test(html.slice(start, start + 6)) ? 'style' : 'script';
    const open = html.indexOf('>', start);
    // Search case-insensitively without toLowerCase(): lowercasing can change the length of
    // the text (the Turkish capital dotted I becomes two characters), which shifts every index.
    const rest = open === -1 ? -1 : html.slice(open).search(new RegExp(`</${tag}>`, 'i'));
    const close = rest === -1 ? -1 : open + rest;
    if (open === -1 || close === -1) throw new Error(`a <${tag}> tag is never closed`);
    const attributes = html.slice(start + 1 + tag.length, open).trim();
    blocks.push({ tag, attributes, text: html.slice(open + 1, close) });
    i = close + tag.length + 3;
  }
  return blocks;
}

// A script runs only if it has no type, or a JavaScript type. A block such as
// <script type="text/plain"> is data, so the browser never runs it.
const runs = block => block.tag === 'style' ||
  !/\btype\s*=/i.test(block.attributes) || /\btype\s*=\s*["']?(module|text\/javascript)["']?/i.test(block.attributes);

// The fingerprint the browser computes: SHA-256 of the block's exact text,
// after line endings are turned into \n (the browser does this when it reads
// the page), written in base64.
export function fingerprint(text) {
  const normal = text.replace(/\r\n?/g, '\n');
  return 'sha256-' + crypto.createHash('sha256').update(normal, 'utf8').digest('base64');
}

// Replace each HTML comment with spaces of the same length, so the searches
// below ignore comments while every position in the file stays the same.
const blankComments = html => html.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ' '));

// ---------------------------------------------------------------------------
// 2. Read the Content Security Policy from its <meta> tag.
// ---------------------------------------------------------------------------
const POLICY = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/gi;

export function readPolicy(html) {
  const found = [...blankComments(html).matchAll(POLICY)];
  if (found.length !== 1) return null;
  const directives = {};
  for (const part of found[0][1].split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives[name.toLowerCase()] = sources;
  }
  return { text: found[0][1], index: found[0].index, directives };
}

// ---------------------------------------------------------------------------
// 3. The checks. Each returns { rule, ok, detail }.
// Rules whose id is listed in `allow` are skipped (reported as allowed).
// ---------------------------------------------------------------------------
const RISKY = [
  // id        what it finds                     why it's risky
  ['html',     /\.(innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, 'turns text into HTML, the usual way code gets injected'],
  ['eval',     /\beval\s*\(|\bnew\s+Function\b|\b(setTimeout|setInterval)\s*\(\s*['"`]/, 'runs text as code'],
  ['network',  /\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b|\bimportScripts\b/, 'talks to the network'],
  ['fetch',    /\bfetch\s*\(/, 'talks to the network (allow it if the page loads its own files)'],
  ['storage',  /\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie/, 'keeps data on the device (allow it if that is the feature)'],
  ['worker',   /\bserviceWorker\b|\bnew\s+(Shared)?Worker\b/, 'runs code in the background'],
  ['window',   /\bwindow\.open\s*\(|\blocation\s*(=|\.href\s*=|\.assign|\.replace)/, 'opens or leaves the page'],
];

export function checkPage(html, allow = []) {
  const results = [];
  const add = (rule, ok, detail = '', advice = false) => results.push({
    rule, detail, advice,                          // advice: reported, but never a failure
    ok: ok || advice || allow.includes(rule),
    allowed: !ok && !advice && allow.includes(rule),
    warning: !ok && advice,
  });

  let blocks;
  try { blocks = findBlocks(html); } catch (error) { return [{ rule: 'readable', ok: false, detail: error.message }]; }
  const scripts = blocks.filter(b => b.tag === 'script' && runs(b));
  const styles = blocks.filter(b => b.tag === 'style');
  const policy = readPolicy(html);
  const page = blankComments(html);

  add('policy-present', policy !== null, 'there must be exactly one Content-Security-Policy <meta> tag');
  if (!policy) return results;
  const d = policy.directives;
  const firstCode = page.search(/<script\b|<style\b|<link\b/i);
  add('policy-first', firstCode === -1 || policy.index < firstCode, 'the policy must come before any script, style or link');
  add('default-none', (d['default-src'] || []).join(' ') === "'none'", "default-src must be 'none'");
  add('base-uri', (d['base-uri'] || []).join(' ') === "'none'", "base-uri must be 'none'");
  add('form-action', (d['form-action'] || []).join(' ') === "'none'", "form-action must be 'none'");
  add('trusted-types', (d['require-trusted-types-for'] || []).join(' ') === "'script'", "require-trusted-types-for must be 'script'");
  add('no-unsafe', !/'unsafe-|'wasm-unsafe/.test(policy.text), "no 'unsafe-...' source");
  // Allowed sources: quoted keywords and fingerprints ('self', 'none', 'sha256-...'),
  // and the page's own in-memory data (blob:, data:). Anything else names
  // another site or every site. (trusted-types lists policy names, not sites.)
  const wide = Object.entries(d).filter(([name]) => name !== 'trusted-types')
    .flatMap(([, sources]) => sources).filter(s => !/^'[^']+'$/.test(s) && s !== 'blob:' && s !== 'data:');
  add('no-wide-sources', wide.length === 0, wide.length ? `found ${wide.join(' ')}: only the page's own site may be named` : 'no wildcard or outside-site sources');

  for (const [tag, list] of [['script', scripts], ['style', styles]]) {
    const wanted = list.map(b => fingerprint(b.text)).sort();
    const listed = (d[`${tag}-src`] || []).filter(s => s.startsWith("'sha256-")).map(s => s.slice(1, -1)).sort();
    add(`${tag}-fingerprints`, wanted.join(' ') === listed.join(' '),
        `${tag}-src should list exactly ${wanted.length ? wanted.join(' ') : 'no fingerprints'}`);
    add(`${tag}-hash-only`, (d[`${tag}-src`] || []).every(s => s.startsWith("'sha256-")), `${tag}-src may only list fingerprints`);
  }

  add('no-outside-files', !/<(script|link|img|iframe|audio|video|source|embed|object)\b[^>]*\s(src|href|data)\s*=\s*["']?(https?:)?\/\//i.test(page),
      'nothing may be loaded from another site');
  add('no-inline-handlers', !/<[a-z][^>]*\son[a-z]+\s*=/i.test(page), 'onclick= and similar attributes are blocked by the policy');
  add('no-style-attributes', !/<[a-z][^>]*\sstyle\s*=/i.test(page), 'style= attributes are blocked by the policy');
  add('links-https', [...page.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"']*)["']/gi)].every(m => !/^(http:|javascript:|data:)/i.test(m[1])),
      'links must be https, relative or #');

  const code = scripts.map(b => b.text).join('\n');
  for (const [rule, pattern, why] of RISKY) {
    const match = code.match(pattern);
    add(rule, !match, match ? `found "${match[0]}": ${why}` : why);
  }
  add('ascii', /^[\x00-\x7F]*$/.test(html), 'plain ASCII files read the same in any text encoding', true);
  return results;
}

// Write the current fingerprints into script-src and style-src, keeping any
// other sources those directives list.
export function fixFingerprints(html) {
  const policy = readPolicy(html);
  if (!policy) throw new Error('there must be exactly one Content-Security-Policy <meta> tag');
  const blocks = findBlocks(html);
  let text = policy.text;
  for (const tag of ['script', 'style']) {
    const hashes = blocks.filter(b => b.tag === tag && runs(b)).map(b => `'${fingerprint(b.text)}'`);
    const name = `${tag}-src`;
    const others = (policy.directives[name] || []).filter(s => !s.startsWith("'sha256-"));
    const sources = [...hashes, ...others];
    const directive = new RegExp(`(^|;)\\s*${name}\\s[^;]*`);
    if (directive.test(text)) text = text.replace(directive, (m, sep) => `${sep}${sep ? ' ' : ''}${name} ${sources.join(' ') || "'none'"}`);
    else if (hashes.length) text = text.replace(/default-src[^;]*/, m => `${m}; ${name} ${sources.join(' ')}`);
  }
  const start = html.indexOf(policy.text, policy.index);
  return html.slice(0, start) + text + html.slice(start + policy.text.length);
}

// ---------------------------------------------------------------------------
// 4. Command line
// ---------------------------------------------------------------------------
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const file = process.argv[2];
  const allow = (process.argv.find(a => a.startsWith('--allow=')) || '--allow=').slice(8).split(',').filter(Boolean);
  let html;
  try { html = fs.readFileSync(file, 'utf8'); } catch {
    console.error('Usage: node page-check.mjs PAGE.html [--allow=rule,rule] [--fix-fingerprints]');
    process.exit(2);
  }
  if (process.argv.includes('--fix-fingerprints')) {
    fs.writeFileSync(file, fixFingerprints(html));
    console.log(`Updated the fingerprints in ${file}.`);
    html = fs.readFileSync(file, 'utf8');
  }
  const results = checkPage(html, allow);
  for (const r of results) {
    const label = r.allowed ? 'allow' : r.warning ? 'note ' : r.ok ? 'ok   ' : 'FAIL ';
    console.log(`${label} ${r.rule.padEnd(20)} ${r.ok && !r.allowed && !r.warning ? '' : r.detail}`);
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(failed ? `${failed} check(s) failed.` : 'All checks passed.');
  process.exitCode = failed ? 1 : 0;
}
