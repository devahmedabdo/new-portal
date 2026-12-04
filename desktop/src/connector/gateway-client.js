// @ts-check
'use strict';

/**
 * The lab API's connector routes — `/instrument-gateway/*`, authenticated by
 * the connector's key and nothing else.
 *
 * Answers come in the API's `{ success, data }` envelope; `body` is the data.
 * A network failure (no route, refused, timed out) rejects with
 * `GatewayUnreachable`, so the caller can tell "the server said no" from
 * "the server was not there".
 */

class GatewayUnreachable extends Error {}

class GatewayClient {
  /**
   * @param {{ serverUrl: string, key: string, fetchImpl?: typeof fetch, timeoutMs?: number, headers?: Record<string, string> }} options
   *   `headers` go with every request — on a LAN client, the device credential
   *   the laboratory server's gateway asks for.
   */
  constructor(options) {
    this.serverUrl = String(options.serverUrl ?? '').trim().replace(/\/+$/, '');
    this.key = String(options.key ?? '').trim();
    this.fetch = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.headers = options.headers ?? {};
  }

  /**
   * @param {'GET' | 'POST'} method @param {string} route @param {unknown} [body]
   * @returns {Promise<{ status: number, body: any, message?: string, errors?: Record<string, unknown> }>}
   *   `errors`: a refusal's reasons — a branch copy's `errors.copy` (D37) among them.
   */
  async request(method, route, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    /** @type {Response} */
    let response;
    let text = '';
    try {
      response = await this.fetch(`${this.serverUrl}/instrument-gateway/${route}`, {
        method,
        headers: {
          ...this.headers,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-connector-key': this.key,
          'x-lang': 'en',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      // The body too, within the same time: a reply whose body never ends would
      // otherwise hold the queue (and the heartbeat behind it) for good.
      text = await response.text();
    } catch (error) {
      throw new GatewayUnreachable(controller.signal.aborted ? 'the server did not answer in time' : /** @type {Error} */ (error).message);
    } finally {
      clearTimeout(timer);
    }
    /** @type {any} */
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    const data = json && typeof json === 'object' && 'data' in json ? json.data : json;
    const errors = json && typeof json === 'object' ? (json.errors ?? json.data?.errors) : undefined;
    return { status: response.status, body: data, message: json?.message, ...(errors && typeof errors === 'object' ? { errors } : {}) };
  }

  config() {
    return this.request('GET', 'config');
  }

  /** @param {object} report */
  heartbeat(report) {
    return this.request('POST', 'heartbeat', report);
  }

  /** @param {object[]} messages */
  results(messages) {
    return this.request('POST', 'results', { messages });
  }

  /** @param {{ instrument: string, sampleIds: string[], messageId?: string, raw?: string }} query */
  orders(query) {
    return this.request('POST', 'orders', query);
  }
}

module.exports = { GatewayClient, GatewayUnreachable };
