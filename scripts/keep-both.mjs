/**
 * Resolve append-style merge conflicts by keeping both sides in order.
 *
 * Several agents append to the same three files: a test at the end of a spec,
 * a rule at the end of the stylesheet. Git marks the whole tail as conflicting
 * even though the two additions are independent and both are wanted. Deleting
 * the markers by hand has twice welded two test bodies together, because the
 * conflict can split mid-function and both sides then share the trailing
 * brace. This keeps both blocks and reports what it did; typecheck is still
 * the thing that proves the result parses.
 *
 * Usage: node scripts/keep-both.mjs <file> [...files]
 */
import { readFileSync, writeFileSync } from 'node:fs';

let failed = false;

for (const file of process.argv.slice(2)) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const out = [];
  let kept = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.startsWith('<<<<<<<')) { out.push(line); continue; }
    const head = [];
    const theirs = [];
    let target = head;
    let closed = false;
    for (index += 1; index < lines.length; index += 1) {
      const inner = lines[index];
      if (inner.startsWith('=======')) { target = theirs; continue; }
      if (inner.startsWith('>>>>>>>')) { closed = true; break; }
      target.push(inner);
    }
    if (!closed) {
      console.error(`${file}: unterminated conflict marker`);
      failed = true;
      break;
    }
    out.push(...head, ...theirs);
    kept += 1;
  }
  if (failed) break;
  writeFileSync(file, out.join('\n'));
  console.log(`${file}: kept both sides of ${kept} conflict(s)`);
}

process.exit(failed ? 1 : 0);
