// main.ts — Ember Coast Grand Prix (make.fun best-racing-game-20261202-2000).
//
// Hands the entry in: copies game/ and screenshots/ from this repository
// into the output directory and writes /output/dossier.json with
// buildDossier from vendor/makefun-game.ts (the kit's library, unchanged).
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The program is deterministic: same repository in, same bytes out.
// It reads only this repository and writes only the output directory.

import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps: only text_max_bytes shapes the dossier bytes;
// the others refuse an entry the scorer would refuse (more than 4
// screenshots or one over 256 KiB; more than 993 files in game/ or
// 48 MiB of game files in all; a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function walk(dir: string, base: string, acc: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = base ? `${base}/${name}` : name;
    const st = statSync(full);
    if (st.isDirectory()) walk(full, rel, acc);
    else if (st.isFile()) acc.push(rel);
  }
}

function refusalReport(dir: string): string[] {
  const found: string[] = [];
  const gameDir = join(dir, 'game');
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(join(gameDir, 'index.html'))) {
    found.push('game/index.html: missing');
  }
  const files: string[] = [];
  if (existsSync(gameDir)) walk(gameDir, '', files);
  if (files.length > caps.game_max_files!) {
    found.push(`game/: ${files.length} files, over the ${caps.game_max_files} cap`);
  }
  let bytes = 0;
  for (const f of files) {
    const full = join(gameDir, f);
    const size = statSync(full).size;
    bytes += size;
    if (Buffer.byteLength(f, 'utf8') > 1000) found.push(`game/${f}: path over 1000 bytes`);
  }
  if (bytes > caps.game_max_bytes!) {
    found.push(`game/: ${bytes} bytes in all, over the ${caps.game_max_bytes} cap`);
  }
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((n) => !n.startsWith('.'))
    : [];
  if (shots.length === 0 || shots.length > caps.screenshots!.max) {
    found.push(`screenshots/: ${shots.length} images, need 1 to ${caps.screenshots!.max}`);
  }
  for (const s of shots) {
    const size = statSync(join(shotsDir, s)).size;
    if (size > caps.screenshots!.max_bytes) {
      found.push(`screenshots/${s}: ${size} bytes, over the ${caps.screenshots!.max_bytes} cap`);
    }
  }
  return found;
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  const found = refusalReport(out);
  console.error('main.ts: no dossier.json written: buildDossier refuses this entry:');
  for (const line of found) console.error(`  - ${line}`);
  console.error(`(buildDossier stopped at the first it met: ${err.message})`);
  process.exitCode = 1;
}
