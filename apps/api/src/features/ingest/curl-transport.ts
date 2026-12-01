import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// v393 WDCURL (the owner's call, 2026-12-01): Workday's Cloudflare answers Node's fetch with a bot check (429,
// `cf-mitigated: challenge`) and the very same request sent by curl with its answer (the owner's workday-node-check
// --compare). So TailorIT's Workday reads (the job list's POST and a job's read) go out through curl: one curl per
// request, with the request's own headers (its User-Agent included) and the ones Node's fetch adds, HTTP/1.1, no
// redirect followed (the ingest client follows them: http.ts fetchFollowing), no cookie, no proxy, no .curlrc, the
// answer unpacked (--compressed) and handed back as a fetch Response. Everything else about the request (the outbound
// checks, the POST allow-list, the Workday lane's turn and pace, the answer's handling) stays the ingest client's.

/** The largest answer curl takes (the caller's own cap, WORKDAY_ANSWER_MAX_BYTES, is checked on the Response). */
const CURL_MAX_BYTES = 16 * 1024 * 1024;
/** curl's own time limit runs this long after the request's, so the request's signal ends it first. */
const CURL_TIME_MARGIN_S = 5;
/** The headers Node's fetch adds on its own (the request the owner's curl test sent with them answered 200). */
const FETCH_DEFAULTS: ReadonlyArray<[string, string]> = [
  ['Accept-Language', '*'],
  ['Sec-Fetch-Mode', 'cors'],
  ['Accept-Encoding', 'gzip, deflate'],
];
/** Headers curl's unpacked answer no longer matches. */
const DROPPED_ANSWER_HEADERS = /^(?:content-encoding|content-length|transfer-encoding)$/i;

/** curl's path: Git for Windows' (the one the owner's tests ran) when it is there, else the one on the PATH. */
function curlPath(): string {
  if (process.platform !== 'win32') return 'curl';
  const git = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'mingw64', 'bin', 'curl.exe');
  return existsSync(git) ? git : 'curl.exe';
}

/** Whether this process's fetch is not Node's own (a loader replaced it, as the browser tests' servers do): it is kept. */
export function fetchReplaced(): boolean {
  return globalThis.fetch.name !== 'fetch';
}

/** The request's headers in their own spelling (a plain object keeps it; Headers gives lower case). */
function headerPairs(headers: RequestInit['headers']): Array<[string, string]> {
  if (!headers) return [];
  if (headers instanceof Headers) return [...headers.entries()];
  if (Array.isArray(headers)) return headers.map(([name, value]) => [String(name), String(value)]);
  return Object.entries(headers as Record<string, string>).map(([name, value]) => [name, String(value)]);
}

/** The body of a request as curl's stdin, or null for none. */
function bodyBytes(body: RequestInit['body']): Buffer | null {
  if (body === undefined || body === null) return null;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(new Uint8Array(body));
  throw new TypeError('curl-transport sends a string or bytes as a body');
}

/** curl's stdout (-D - then the body) as a Response: informational blocks (1xx) skipped, the last block's headers. */
function responseOf(out: Buffer, method: string): Response {
  let at = 0;
  for (;;) {
    const end = out.indexOf('\r\n\r\n', at);
    if (end < 0) throw new Error('curl gave no complete answer header');
    const lines = out.subarray(at, end).toString('latin1').split('\r\n');
    at = end + 4;
    const status = /^HTTP\/[\d.]+\s+(\d{3})(?:\s+(.*))?$/.exec(lines[0] ?? '');
    if (!status) throw new Error('curl gave an answer with no status line');
    const code = Number(status[1]);
    if (code >= 100 && code < 200) continue;
    const headers = new Headers();
    for (const line of lines.slice(1)) {
      const colon = line.indexOf(':');
      if (colon <= 0) continue;
      const name = line.slice(0, colon).trim();
      if (DROPPED_ANSWER_HEADERS.test(name)) continue;
      try {
        headers.append(name, line.slice(colon + 1).trim());
      } catch {
        /* a header fetch would refuse is left out */
      }
    }
    const noBody = method === 'HEAD' || code === 204 || code === 205 || code === 304;
    const statusText = (status[2] ?? '').replace(/[^\x20-\x7e]/g, '');
    return new Response(noBody ? null : out.subarray(at), { status: code, statusText, headers });
  }
}

/**
 * A fetch that sends through curl (see the top). `timeoutMs` is the client's (INGEST_HTTP_TIMEOUT_MS); the request's
 * signal ends curl at once (its reason is the rejection, as fetch's).
 */
export function curlFetch(timeoutMs: number): (url: string, init: RequestInit) => Promise<Response> {
  const curl = curlPath();
  return (url, init) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init.signal ?? undefined;
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const method = (init.method ?? 'GET').toUpperCase();
      const body = bodyBytes(init.body);
      const pairs = headerPairs(init.headers);
      const named = new Set(pairs.map(([name]) => name.toLowerCase()));
      for (const [name, value] of FETCH_DEFAULTS) if (!named.has(name.toLowerCase())) pairs.push([name, value]);
      const args = ['-q', '-sS', '--http1.1', '--noproxy', '*', '--compressed', '--max-time', String(Math.ceil(timeoutMs / 1000) + CURL_TIME_MARGIN_S)];
      args.push('--max-filesize', String(CURL_MAX_BYTES), '-D', '-', '-H', 'Expect:');
      for (const [name, value] of pairs) args.push('-H', `${name}: ${value}`);
      if (method !== 'GET' && !(method === 'POST' && body)) args.push('-X', method);
      if (body) args.push('--data-binary', '@-');
      args.push(url);

      const child = spawn(curl, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      let settled = false;
      const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        action();
      };
      const onAbort = () => {
        child.kill();
        finish(() => reject(signal?.reason));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
      child.on('error', (error) => finish(() => reject(new Error(`curl could not start (${curl}): ${error.message}`))));
      child.on('close', (code) => {
        if (code !== 0) {
          const said = Buffer.concat(err).toString('utf8').trim().slice(0, 300);
          finish(() => reject(new Error(`curl exit ${code}${said ? `: ${said}` : ''}`)));
          return;
        }
        finish(() => {
          try {
            resolve(responseOf(Buffer.concat(out), method));
          } catch (error) {
            reject(error);
          }
        });
      });
      child.stdin.on('error', () => undefined);
      child.stdin.end(body ?? undefined);
    });
}
