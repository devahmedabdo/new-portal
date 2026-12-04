// @ts-check
'use strict';
const fs = require('node:fs');
const path = require('node:path');

/**
 * Why a lab app build may NOT ship in an installer or a server bundle, or null
 * when it may.
 *
 * Only a PRODUCTION build ships (`ng build lab`). A development build
 * (`ng build lab --configuration development`) writes the same `dist/lab/browser`
 * and works in a browser beside `ng serve`, so nothing else catches it — but it
 * names its API as `http://localhost:5000` where a production build finds the
 * laboratory's server from the page, and its screens fail inside the app. Server
 * 1.1.15 and app 1.0.18 (2026-12-01) shipped one: a development build run to
 * check warnings had overwritten the production build minutes before.
 *
 * Told apart by the entry script: production hashes its file names
 * (`main-BSU5353D.js`); development does not (`main.js`).
 *
 * @param {string} dir the build's folder, e.g. dist/lab/browser
 * @returns {string | null}
 */
function labBuildProblem(dir) {
  const index = path.join(dir, 'index.html');
  if (!fs.existsSync(index)) return `No lab app build at ${dir}: run "npx ng build lab" in the workspace root.`;
  const html = fs.readFileSync(index, 'utf8');
  const entries = [...html.matchAll(/<script[^>]*\bsrc="([^"]*main[^"]*\.js)"/g)].map((match) => match[1]);
  if (!entries.length) return `${index} loads no main script: not a lab app build.`;
  if (entries.some((src) => !/(^|\/)main-[A-Za-z0-9]{6,}\.js$/.test(src))) {
    return (
      `${dir} is a DEVELOPMENT build (it loads ${entries.join(', ')}, not a hashed main-<hash>.js). ` +
      'Its screens call http://localhost:5000 and fail in the app. Run "npx ng build lab" (production) and bundle again.'
    );
  }
  return null;
}

/** Throws when the build may not ship. */
function assertShippableLabBuild(/** @type {string} */ dir) {
  const problem = labBuildProblem(dir);
  if (problem) throw new Error(problem);
}

module.exports = { labBuildProblem, assertShippableLabBuild };
