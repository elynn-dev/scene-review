// The Branching dialogue is played from the script in ../scene-script (edit it there). This copies it into the app
// before every dev start and build, so the project also builds where that folder isn't present.
import fs from 'node:fs';
const from = new URL('../../scene-script/', import.meta.url), to = new URL('../src/data/script/', import.meta.url);
fs.mkdirSync(to, { recursive: true });
for (const f of ['friendly-bonding.csv', 'moves.csv']) {
  if (fs.existsSync(new URL(f, from))) fs.copyFileSync(new URL(f, from), new URL(f, to));
}
