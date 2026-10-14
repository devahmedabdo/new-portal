// @ts-check
'use strict';

/**
 * Bytes ⇄ text in the analyser's own character set.
 *
 * An analyser speaks ASCII, Latin-1, UTF-8 or — on a machine set up for
 * Arabic patient names — Windows-1256. Node's own Buffer covers the first
 * three; Windows-1256 needs iconv-lite, which is loaded only when an analyser
 * actually asks for it.
 */

/** @typedef {'ascii' | 'latin1' | 'utf8' | 'windows-1256'} Encoding */

/** @type {any} */
let iconv = null;
function iconvLite() {
  if (!iconv) iconv = require('iconv-lite');
  return iconv;
}

/**
 * @param {Buffer} bytes
 * @param {Encoding | string | undefined} encoding
 */
function decode(bytes, encoding) {
  switch (encoding) {
    case 'utf8':
      return bytes.toString('utf8');
    case 'windows-1256':
      return iconvLite().decode(bytes, 'win1256');
    case 'latin1':
      return bytes.toString('latin1');
    default:
      // ASCII, read as Latin-1 so a stray high byte survives as a character
      // rather than turning into a replacement mark.
      return bytes.toString('latin1');
  }
}

/**
 * @param {string} text
 * @param {Encoding | string | undefined} encoding
 */
function encode(text, encoding) {
  switch (encoding) {
    case 'utf8':
      return Buffer.from(text, 'utf8');
    case 'windows-1256':
      return iconvLite().encode(text, 'win1256');
    default:
      return Buffer.from(text, 'latin1');
  }
}

module.exports = { decode, encode };
