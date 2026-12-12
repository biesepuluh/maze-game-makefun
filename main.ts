// Lantern Deep — make.fun entry hand-in (Node 22+, standard library only).
//
// The game itself is the static site in game/ (index.html plus ES modules,
// canvas 2D, no libraries and no network requests). This program is only the
// courier: it copies game/ and screenshots/ next to this file into the output
// directory and writes dossier.json there with the vendored make.fun library,
// which is the summary the judge reads.
//
// Play locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const entryDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function copyIntoOutput(name: string): void {
  const source = join(entryDir, name);
  if (!existsSync(source)) return;
  cpSync(source, join(outputDir, name), { recursive: true });
}

if (!existsSync(join(entryDir, 'game', 'index.html'))) {
  console.error('Lantern Deep: game/index.html is missing — nothing to hand in.');
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
copyIntoOutput('game');
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
copyIntoOutput('screenshots');

// The scorer's caps, mirrored so a local run refuses exactly what scoring
// would refuse: dossier text budget, at most 4 screenshots of 256 KiB each,
// and the game tree's file-count / total-bytes / path-length limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log('Lantern Deep: dossier.json written (' + dossier.length + ' bytes).');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // The grader keeps a run's output from you, so surface the refusal here,
  // where a local run can still fix it before submitting.
  console.error('Lantern Deep: buildDossier refused this entry: ' + err.message);
  process.exitCode = 1;
}
