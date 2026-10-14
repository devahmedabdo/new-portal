/**
 * Links the exercise dataset into the fitness app.
 *
 *   npm run fitness:dataset
 *   npm run fitness:dataset -- D:/somewhere/else/exercises-dataset-main
 *
 * The dataset (one 8.7 MB JSON file, 1,324 images, 1,324 GIFs — about 150 MB)
 * is its own download and does not belong in this repository. Angular refuses
 * an asset folder outside the workspace, so the app reaches it through
 * `projects/fitness/exercise-db`: a directory JUNCTION to the dataset (a
 * symlink elsewhere). No copy, nothing to commit — the path is gitignored —
 * and `angular.json` serves `data/`, `images/` and `videos/` from it under
 * `/exercises/`.
 *
 * Without the link the app still builds, and then fails the one way that is
 * hard to read: an exercise browser that says the library could not load. So
 * this checks the three folders are really there, and says so when not.
 */
import { existsSync, lstatSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const link = join(root, 'projects', 'fitness', 'exercise-db');
const target = resolve(
  process.argv[2] ?? process.env.FITNESS_DATASET ?? 'D:/Back-End/exercises-dataset-main/exercises-dataset-main',
);

const REQUIRED = ['data/exercises.json', 'images', 'videos'];
const missing = REQUIRED.filter((entry) => !existsSync(join(target, entry)));
if (missing.length) {
  console.error(
    `\n  No exercise dataset at ${target}\n  (missing: ${missing.join(', ')}).\n` +
      '  Pass its folder: npm run fitness:dataset -- <path to exercises-dataset-main>\n',
  );
  process.exit(1);
}

if (existsSync(link) || isDanglingLink(link)) {
  const current = safeReadLink(link);
  if (current && resolve(current) === target) {
    console.log(`Already linked: projects/fitness/exercise-db → ${target}`);
    process.exit(0);
  }
  if (!lstatSync(link).isSymbolicLink() && !current) {
    console.error(`\n  projects/fitness/exercise-db exists and is a real folder, not a link. Remove it first.\n`);
    process.exit(1);
  }
  rmSync(link, { recursive: false, force: true });
}

// A junction needs no administrator rights on Windows; elsewhere this is a plain symlink.
symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
console.log(`Linked: projects/fitness/exercise-db → ${target}`);

function isDanglingLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function safeReadLink(path) {
  try {
    return readlinkSync(path);
  } catch {
    return null;
  }
}
