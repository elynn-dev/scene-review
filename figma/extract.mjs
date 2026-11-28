// Pulls the Figma exports (use_figma results tagged "__export", see figma/export.js) out of a
// Claude Code session log and saves each one as figma/raw/<tag>.json.
//   node figma/extract.mjs <session.jsonl>
// A later export with the same tag replaces the earlier one.
import fs from 'node:fs';
import path from 'node:path';

const log = process.argv[2];
if (!log) { console.error('usage: node figma/extract.mjs <session.jsonl>'); process.exit(1); }
const out = path.join(path.dirname(new URL(import.meta.url).pathname), 'raw');
fs.mkdirSync(out, { recursive: true });

const found = {};
for (const line of fs.readFileSync(log, 'utf8').split('\n')) {
  if (!line.includes('__export')) continue;
  let rec; try { rec = JSON.parse(line); } catch { continue; }
  const content = rec?.message?.content;
  if (!Array.isArray(content)) continue;
  for (const part of content) {
    if (part.type !== 'tool_result') continue;
    const c = part.content;
    const texts = typeof c === 'string' ? [c] : (c || []).map(x => x?.text || '');
    for (const t of texts) {
      if (!t.includes('"__export"')) continue;
      let d; try { d = JSON.parse(t); } catch { continue; }
      if (d && d.__export && !d.size) { delete found[d.__export]; found[d.__export] = d; } // keeps log order
    }
  }
}
for (const [tag, d] of Object.entries(found)) fs.writeFileSync(path.join(out, tag + '.json'), JSON.stringify(d));
// the order exports were made in: build.mjs applies them in this order (newer ones replace older data)
const prev = fs.existsSync(path.join(out, '_order.json')) ? JSON.parse(fs.readFileSync(path.join(out, '_order.json'), 'utf8')) : [];
const order = [...prev.filter(t => !(t in found)), ...Object.keys(found)];
fs.writeFileSync(path.join(out, '_order.json'), JSON.stringify(order));
console.log('saved', Object.keys(found).sort().join(', '));
