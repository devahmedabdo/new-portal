#!/usr/bin/env node
// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Turns a laboratory server's stack traces back into files and lines.
 *
 * Its code is bytecode (tools/bytecode.js), so an error there reads
 * `…\api\dist\apps\lab\apps\lab\src\main.jsc:1:620`: the bytecode has one line
 * and no source. The bundle's symbols folder — written beside it at build time,
 * never shipped — maps each position back, through nest build's map, to the
 * TypeScript:
 *
 *   node tools/decode-stack.js --symbols=<bundle>-symbols [api.log]    (or the log on stdin)
 *
 * Prints the text with `[file:line:column]` after every position it found.
 * Use the symbols of the SAME build: another build's positions differ.
 */

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * The segments of a source map's `mappings`, line by line, with absolute values:
 * [generatedColumn, source, sourceLine, sourceColumn] (all 0-based).
 * @param {string} mappings
 */
function decodeMappings(mappings) {
  /** @type {number[][][]} */
  const lines = [];
  let source = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  for (const line of mappings.split(';')) {
    /** @type {number[][]} */
    const segments = [];
    let column = 0;
    for (const segment of line.split(',')) {
      if (!segment) continue;
      /** @type {number[]} */
      const values = [];
      let value = 0;
      let shift = 0;
      for (const char of segment) {
        const digit = BASE64.indexOf(char);
        if (digit < 0) throw new Error(`Not a source map: "${char}" in its mappings.`);
        value += (digit & 31) << shift;
        if (digit & 32) shift += 5;
        else {
          values.push(value & 1 ? -(value >>> 1) : value >>> 1);
          value = 0;
          shift = 0;
        }
      }
      column += values[0];
      if (values.length >= 4) {
        source += values[1];
        sourceLine += values[2];
        sourceColumn += values[3];
        segments.push([column, source, sourceLine, sourceColumn]);
      }
    }
    lines.push(segments.sort((a, b) => a[0] - b[0]));
  }
  return lines;
}

/**
 * The original position of a 1-based line and column in a compiled file, or null.
 * @param {{ sources: string[], mappings: string }} map
 * @param {number} line
 * @param {number} column
 */
function originalPosition(map, line, column) {
  const segments = decodeMappings(map.mappings)[line - 1] ?? [];
  let found = null;
  for (const segment of segments) {
    if (segment[0] > column - 1) break;
    found = segment;
  }
  if (!found) return null;
  return { source: map.sources[found[1]], line: found[2] + 1, column: found[3] + 1 };
}

/**
 * The map for a compiled file named in a log, found by the longest tail of its
 * path that the symbols folder holds (the laboratory's install folder is not the build's).
 * @param {string} symbols @param {string} file the .jsc path as the log names it
 */
function mapFor(symbols, file) {
  const parts = file.replace(/\\/g, '/').split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const candidate = path.join(symbols, ...parts.slice(i)) + '.map';
    if (fs.existsSync(candidate)) return JSON.parse(fs.readFileSync(candidate, 'utf8'));
  }
  return null;
}

/** @param {string} text @param {string} symbols */
function decode(text, symbols) {
  /** @type {Map<string, any>} */
  const maps = new Map();
  return text.replace(/((?:[A-Za-z]:)?[^\s():"'`]*\.jsc):(\d+):(\d+)/g, (whole, file, line, column) => {
    if (!maps.has(file)) maps.set(file, mapFor(symbols, file));
    const map = maps.get(file);
    const at = map && originalPosition(map, Number(line), Number(column));
    return at ? `${whole} [${at.source}:${at.line}:${at.column}]` : whole;
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const symbols = args.find((arg) => arg.startsWith('--symbols='))?.slice('--symbols='.length);
  const file = args.find((arg) => !arg.startsWith('--'));
  if (!symbols || !fs.existsSync(symbols)) {
    console.error('Usage: node tools/decode-stack.js --symbols=<bundle>-symbols [log file]   (or the log on stdin)');
    process.exit(1);
  }
  const text = fs.readFileSync(file ?? 0, 'utf8');
  process.stdout.write(decode(text, symbols));
}

module.exports = { decode, decodeMappings, originalPosition };
