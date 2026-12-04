#!/usr/bin/env node
'use strict';

/**
 * Copies the lab app's production build into `app-bundle/lab`, which the
 * installer carries for OFFLINE mode. Build it first, from the workspace root:
 *
 *   npx ng build lab
 *
 * Source maps are left behind: they are not needed to run, and they double
 * the size.
 */

const fs = require('node:fs');
const path = require('node:path');
const { labBuildProblem } = require('./lab-build');

const source = path.resolve(__dirname, '..', '..', 'dist', 'lab', 'browser');
const target = path.resolve(__dirname, '..', 'app-bundle', 'lab');

// A production build only: a development one ships screens that fail (tools/lab-build.js).
const problem = labBuildProblem(source);
if (problem) {
  console.error(problem);
  process.exit(1);
}

fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true, filter: (file) => !file.endsWith('.map') });

let files = 0;
let bytes = 0;
(function count(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count(full);
    else {
      files++;
      bytes += fs.statSync(full).size;
    }
  }
})(target);
console.log(`bundled the lab build: ${files} files, ${(bytes / 1024 / 1024).toFixed(1)} MB → ${target}`);
