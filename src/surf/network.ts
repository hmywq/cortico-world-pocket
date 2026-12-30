/** Allowed DNS results are pinned to each socket; redirects repeat the same checks. */
import { lookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect, isIP, type Socket, type TcpNetConnectOpts } from 'node:net';
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib';
import ipaddr from 'ipaddr.js';
export type FailureKind = 'invalid_input' | 'address_denied' | 'access_denied' | 'not_found'
  | 'no_subtitle' | 'timeout' | 'network_error' | 'protocol_error' | 'source_limit'
  | 'cursor_expired' | 'cursor_mismatch' | 'content_unavailable' | 'browser_unavailable';

export class ReadError extends Error {
  constructor(readonly kind: FailureKind, message: string) { super(message); }
}

export function asReadError(error: unknown): ReadError {
  if (error instanceof ReadError) return error;
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name))
    return new ReadError('timeout', '读取已取消或超时。');
  return new ReadError('network_error', '读取失败，未取得可用内容。');
}

export interface NetworkLimits { requestTimeoutMs: number; maxDownloadBytes: number }
export interface Address { address: string; family: number }
export type Resolver = (hostname: string) => Promise<Address[]>;
export interface PublicResponse { url: string; status: number; headers: Record<string, string>; body: Buffer }
export interface GetOptions {
  rawComments?: boolean;
  headers?: Record<string, string>; allowHost?: (hostname: string) => boolean;
}
export interface ReadOperation {
  readonly signal: AbortSignal;
  readonly downloadedBytes: number;
  get(url: string, options?: GetOptions): Promise<PublicResponse>;
  /** Sends once and returns a redirect response as is, so the body never reaches a second host. */
  postJson(url: string, payload: unknown, allowHost: (hostname: string) => boolean): Promise<PublicResponse>;
  connect(url: string): Promise<Socket>;
  accountBytes(bytes: number): void;
  close(): void;
}

export function validatePublicUrl(input: string): URL {
  if (typeof input !== 'string' || input.length > 8192) throw new ReadError('invalid_input', 'URL 为空或过长。');
  let url: URL;
  try { url = new URL(input); } catch { throw new ReadError('invalid_input', '需要完整的 HTTP(S) URL。'); }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || isIP(hostname.replace(/^\[|\]$/g, '')) || !hostname.includes('.')
    || /(^|\.)(localhost|local|localdomain|internal|lan|home|onion|invalid)\.*$/.test(hostname))
    throw new ReadError('address_denied', '只允许公开域名，不能读取本地、IP 或带账号信息的地址。');
  url.hostname = hostname;
  return url;
}

export function isPublicAddress(address: string): boolean {
  try {
    const parsed = ipaddr.parse(address);
    if (parsed.range() !== 'unicast') return false;
    return parsed.kind() === 'ipv4' || parsed.match(ipaddr.parse('2000::'), 3);
  } catch { return false; }
}

export function waitWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) { void promise.catch(()=>{}); abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function responseHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).filter((entry): entry is [string, string | string[]] => entry[1] !== undefined)
    .filter(([key]) => key !== 'set-cookie')
    .map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : value]));
}

export const biliVisitorCookie = /^buvid3=[a-zA-Z0-9._%+/-]{1,128}={0,2}(?:; buvid4=[a-zA-Z0-9._%+/-]{1,128}={0,2})?$/;

export function requestHeaders(options: GetOptions, url?: URL): Record<string, string> {
  const headers: Record<string, string> = {
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    'accept-encoding': 'gzip, deflate, br', accept: '*/*', 'accept-language': 'zh-CN,zh;q=0.9',
  };
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    if (['accept', 'accept-language', 'referer', 'user-agent'].includes(key.toLowerCase())) headers[key.toLowerCase()] = value;
    // Recheck the actual destination on every hop. Never forward general cookies.
    if (key === 'cookie' && url?.origin === 'https://api.bilibili.com' && url.pathname === '/x/web-interface/wbi/search/type'
      && biliVisitorCookie.test(value)) headers.cookie = value;
  }
  return headers;
}

export async function publicAddresses(url: URL, signal: AbortSignal,
  resolve: Resolver = hostname => lookup(hostname, { all: true, verbatim: true })): Promise<Address[]> {
  signal.throwIfAborted();
  const addresses = await waitWithSignal(resolve(url.hostname), signal);
  if (!addresses.length || addresses.some(a => !isPublicAddress(a.address)))
    throw new ReadError('address_denied', '域名解析到非公网地址。');
  return addresses;
}

export class PublicClient {
  constructor(private readonly resolve: Resolver = hostname => lookup(hostname, { all: true, verbatim: true })) {}

  operation(limits: NetworkLimits, parent?: AbortSignal): ReadOperation {
    return new Operation(this.resolve, limits, parent);
  }
}

class Operation implements ReadOperation {
  private readonly controller = new AbortController();
  readonly signal: AbortSignal;
  downloadedBytes = 0;

  constructor(private readonly resolve: Resolver, private readonly limits: NetworkLimits, parent?: AbortSignal) {
    this.signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(limits.requestTimeoutMs), ...(parent ? [parent] : [])]);
  }

  close(): void { this.controller.abort(); }

  accountBytes(bytes: number): void {
    this.downloadedBytes += bytes;
    if (this.downloadedBytes > this.limits.maxDownloadBytes)
      throw new ReadError('source_limit', '单次读取的下载量已触及配置上限。');
  }

  async connect(input: string): Promise<Socket> {
    const url = validatePublicUrl(input);
    if (url.port) throw new ReadError('address_denied','浏览器只支持标准端口。');
    const addresses = await this.addresses(url);
    return new Promise((resolve, reject) => {
      const socket = connect({ host: url.hostname, port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
        autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 300, signal: this.signal,
        lookup: (_hostname, _options, callback) => callback(null, addresses) });
      const deadline=setTimeout(()=>socket.destroy(new ReadError('timeout','连接未及时建立。')),7500).unref()
      socket.once('close',()=>clearTimeout(deadline))
      socket.once('connect', () => {
        clearTimeout(deadline)
        const peer = socket.remoteAddress;
        if (peer && addresses.some(a=>ipaddr.process(a.address).toString()===ipaddr.process(peer).toString())) resolve(socket);
        else socket.destroy(new ReadError('address_denied','连接地址核验失败。'));
      });
      socket.once('error', reject);
    });
  }

  async get(input: string, options: GetOptions = {}): Promise<PublicResponse> {
    try {
      let url = validatePublicUrl(input);
      for (let hops = 0; hops <= 5; hops++) {
        const response = await this.send(url, options);
        if (![301, 302, 303, 307, 308].includes(response.status)) return response;
        if (!response.headers.location) throw new ReadError('protocol_error', '重定向缺少目标地址。');
        if (hops === 5) throw new ReadError('access_denied', '重定向次数超出限制。');
        url = validatePublicUrl(new URL(response.headers.location, url).href);
      }
      throw new ReadError('access_denied', '重定向次数超出限制。');
    } catch (error) { throw asReadError(error); }
  }

  async postJson(input: string, payload: unknown, allowHost: (hostname: string) => boolean): Promise<PublicResponse> {
    try { return await this.send(validatePublicUrl(input), { allowHost }, JSON.stringify(payload)); }
    catch (error) { throw asReadError(error); }
  }

  private async send(url: URL, options: GetOptions, body?: string): Promise<PublicResponse> {
    this.signal.throwIfAborted();
    if (options.allowHost && !options.allowHost(url.hostname)) throw new ReadError('address_denied', '目标站点不在本次读取范围内。');
    return this.request(url, await this.addresses(url), options, body);
  }

  private addresses(url: URL): Promise<Address[]> {
    return publicAddresses(url, this.signal, this.resolve);
  }

  private request(url: URL, addresses: Address[], options: GetOptions, body?: string): Promise<PublicResponse> {
    const headers = { ...requestHeaders(options, url), ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
    const connection: Pick<TcpNetConnectOpts, 'autoSelectFamily' | 'autoSelectFamilyAttemptTimeout'> = {
      autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 1000,
    };
    return new Promise((resolve, reject) => {
      const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
        method: body === undefined ? 'GET' : 'POST', headers, agent: false, signal: this.signal,
        ...connection,
        lookup: (_hostname, _options, callback) => callback(null, addresses),
      }, response => {
        const status = response.statusCode ?? 0;
        const normalized = responseHeaders(response.headers);
        if ([301, 302, 303, 307, 308].includes(status)) {
          response.destroy();
          resolve({ url: url.href, status, headers: normalized, body: Buffer.alloc(0) });
          return;
        }
        const encoding = normalized['content-encoding']?.toLowerCase();
        // Bilibili's XML endpoint labels raw DEFLATE as HTTP deflate. Its parser bounds both forms.
        const rawComments = options.rawComments && url.origin === 'https://comment.bilibili.com' && /^\/\d+\.xml$/.test(url.pathname) && encoding === 'deflate';
        const decoder = encoding === 'gzip' ? createGunzip() : encoding === 'deflate' && !rawComments ? createInflate()
          : encoding === 'br' ? createBrotliDecompress() : null;
        if (encoding && encoding !== 'identity' && !decoder && !rawComments) {
          response.destroy();
          reject(new ReadError('protocol_error', '不支持的响应压缩格式。'));
          return;
        }
        if (decoder) response.on('error', error => decoder.destroy(error));
        const stream = decoder ? response.pipe(decoder) : response;
        void (async () => {
          const chunks: Buffer[] = [];
          try {
            for await (const value of stream) {
              const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
              this.accountBytes(chunk.length);
              chunks.push(chunk);
            }
            delete normalized['content-encoding'];
            delete normalized['content-length'];
            delete normalized['transfer-encoding'];
            resolve({ url: url.href, status, headers: normalized, body: Buffer.concat(chunks) });
          } catch (error) { request.destroy(); response.destroy(); decoder?.destroy(); reject(error); }
        })();
      });
      request.on('socket', socket => {
        const verify = () => {
          const peer = socket.remoteAddress;
          if (!peer || !addresses.some(selected => ipaddr.process(peer).toString() === ipaddr.process(selected.address).toString()))
            request.destroy(new ReadError('address_denied', '实际连接地址与已核验地址不一致。'));
        };
        if (socket.remoteAddress) verify(); else socket.once('connect', verify);
      });
      request.on('error', reject);
      request.end(body);
    });
  }
}
