/**
 * check-pushed-data.mjs — check a release pushed by the inventory editor
 * before it replaces public/data (.github/workflows/sync-data.yml).
 *
 *   node scripts/check-pushed-data.mjs <inventory-data checkout> <public/data>
 *
 * The data repository is written by the editor on the Alliance VM, so its
 * contents are checked, not trusted: exactly the expected files, each a
 * regular file matching the size and SHA-256 in manifest.json, parquet files
 * that look like parquet, JSON that parses, and a meta.json naming the
 * manifest's release. The VM portal has already loaded the same files and
 * checked their record count before the editor commits them here.
 *
 * Prints "changed=true|false", "release=<n>" and "by=<user>" for
 * $GITHUB_OUTPUT; exits 1 with a message if the release is refused.
 */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILES = ['inventory_en.parquet', 'inventory_fr.parquet', 'meta.json', 'selftest.json',
  'snapshot_en.json', 'snapshot_fr.json', 'viz_counts.json', 'vocab.json'];
const [repo, pub] = process.argv.slice(2);
const refuse = (msg) => { console.error(`refused: ${msg}`); process.exit(1); };

// Nothing pushed yet: nothing to do.
if (!lstatSync(join(repo, 'manifest.json'), { throwIfNoEntry: false })) { console.log('changed=false'); process.exit(0); }
const m = JSON.parse(readFileSync(join(repo, 'manifest.json'), 'utf8'));
if (!Number.isInteger(m.release) || m.release < 1) refuse('manifest.json has no release number');
if (Object.keys(m.files ?? {}).sort().join() !== [...FILES].sort().join()) refuse('unexpected file list in manifest.json');
let changed = false;
for (const f of FILES) {
  const p = join(repo, 'data', f);
  const st = lstatSync(p, { throwIfNoEntry: false });
  if (!st?.isFile()) refuse(`${f} is missing or not a regular file`);
  const max = f.endsWith('.parquet') ? 50e6 : 20e6;
  if (st.size > max) refuse(`${f} is too large`);
  const buf = readFileSync(p);
  if (buf.length !== m.files[f].size || createHash('sha256').update(buf).digest('hex') !== m.files[f].sha256) refuse(`${f} does not match manifest.json`);
  if (f.endsWith('.parquet')) {
    if (buf.subarray(0, 4).toString() !== 'PAR1' || buf.subarray(-4).toString() !== 'PAR1') refuse(`${f} is not a parquet file`);
  } else {
    let j;
    try { j = JSON.parse(buf.toString('utf8')); } catch { refuse(`${f} is not valid JSON`); }
    if (f === 'meta.json' && j.editor_release !== m.release) refuse('meta.json names another release');
  }
  const now = (() => { try { return readFileSync(join(pub, f)); } catch { return null; } })();
  if (!now || !now.equals(buf)) changed = true;
}
console.log(`changed=${changed}`);
console.log(`release=${m.release}`);
console.log(`by=${String(m.by ?? 'the editor').replace(/[^\w.-]/g, '')}`);
