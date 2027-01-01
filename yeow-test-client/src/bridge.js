// Yeow 运行时 test bridge 的 Node 客户端：读取 plugins/Yeow/test-endpoint.json 并调用本地 API。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function testEndpointFile(dir) {
  return join(dir, 'plugins', 'Yeow', 'test-endpoint.json');
}

/** 等待运行时写入 endpoint 文件（启动竞态保护）。 */
export async function waitForTestEndpoint(dir, { timeout = 15000, file } = {}) {
  const path = file ? file : testEndpointFile(dir);
  const deadline = Date.now() + timeout;
  for (;;) {
    if (existsSync(path)) {
      try { return { ...JSON.parse(readFileSync(path, 'utf8')), file: path }; } catch { /* 正在写入 */ }
    }
    if (Date.now() >= deadline) throw new Error(`timeout waiting for Yeow test endpoint: ${path}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export class TestBridgeClient {
  constructor(endpoint) {
    this.endpoint = endpoint;
    this.url = String(endpoint.url).replace(/\/$/, '');
    this.token = endpoint.token;
  }

  async request(method, path, body) {
    const res = await fetch(this.url + path, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (!res.ok) {
      const err = json?.error;
      throw new Error(err ? `${err.code}: ${err.message}` : `test bridge HTTP ${res.status}: ${String(text).slice(0, 300)}`);
    }
    return json;
  }

  status() { return this.request('GET', '/v1/status'); }
  plugins() { return this.request('GET', '/v1/plugins'); }
  async console(command) {
    const out = await this.request('POST', '/v1/console', { command });
    return Boolean(out?.ok);
  }
  command(line) { return this.console(line); }
  logs({ since = 0, limit = 200 } = {}) {
    const q = new URLSearchParams({ since: String(since), limit: String(limit) });
    return this.request('GET', `/v1/logs?${q}`);
  }
  async waitForLog(pattern, { timeout = 15000, since = 0, interval = 100 } = {}) {
    const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern));
    let cursor = since;
    const deadline = Date.now() + timeout;
    for (;;) {
      const out = await this.logs({ since: cursor, limit: 1000 });
      for (const entry of out.logs ?? []) {
        cursor = Math.max(cursor, entry.seq ?? cursor);
        if (re.test(entry.message ?? '')) return entry;
      }
      if (out.next !== undefined) cursor = Math.max(cursor, out.next);
      if (Date.now() >= deadline) throw new Error(`timeout waiting for server log: ${pattern}`);
      await new Promise((r) => setTimeout(r, interval));
    }
  }
  reload(plugin) { return this.request('POST', `/v1/plugins/${encodeURIComponent(plugin)}/reload`); }
  unload(plugin) { return this.request('POST', `/v1/plugins/${encodeURIComponent(plugin)}/unload`); }
  load(path) { return this.request('POST', '/v1/plugins/load', { path }); }
}

export async function createTestBridgeClient(endpointOrDir, options = {}) {
  if (endpointOrDir && typeof endpointOrDir === 'object' && endpointOrDir.url) return new TestBridgeClient(endpointOrDir);
  return new TestBridgeClient(await waitForTestEndpoint(endpointOrDir, options));
}
