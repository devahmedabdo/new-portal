// @ts-check
'use strict';

const { AstmSession } = require('./astm/session');
const { Hl7Session } = require('./hl7/session');

/**
 * The conversation an analyser's protocol calls for.
 * @param {any} instrument
 * @param {import('./astm/session').SessionHooks} hooks
 */
function createSession(instrument, hooks) {
  return instrument.protocol === 'hl7' ? new Hl7Session(instrument, hooks) : new AstmSession(instrument, hooks);
}

module.exports = { createSession };
