import fs from 'node:fs';
import path from 'node:path';

export class BackendClient {
  constructor({
    url = 'http://127.0.0.1:8787/api/external-chat',
    tokenFile = './credentials/bridge-token',
    tokenHeader = 'X-Bridge-Token',
    timeoutMs = 20_000,
  } = {}) {
    this.url = url;
    this.tokenFile = path.resolve(tokenFile);
    this.tokenHeader = tokenHeader;
    this.timeoutMs = timeoutMs;
  }

  #readToken() {
    try {
      return fs.readFileSync(this.tokenFile, 'utf8').trim();
    } catch {
      return '';
    }
  }

  async chat(payload) {
    const headers = { 'Content-Type': 'application/json' };
    const token = this.#readToken();
    if (token) headers[this.tokenHeader] = token;

    const res = await fetch(this.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `Backend HTTP ${res.status}`);
    }
    return data;
  }
}
