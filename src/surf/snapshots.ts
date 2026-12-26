/** Cursors authenticate an immutable source snapshot and a position, never a page number. */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { SurfingConfigSection } from './config.ts';
import { ReadError } from './network.ts';

export type RecordValue = Record<string, string | number | boolean>;
/** Link marker bounds use Unicode code points within the text unit. */
export interface LinkSpan { id: string; from: number; to: number }
export type Unit = { kind: 'text'; text: string; links?: LinkSpan[]; startSec?: number; endSec?: number }
  | { kind: 'part' | 'result'; value: RecordValue };
export interface TiebaPost { forum: string; title: string; summary: string; url: string }
/** Unseen posts of the fetched upstream page plus the position for the next one. */
export interface TiebaMore { id: string; query: string; posts: TiebaPost[]; page: number; hasMore: boolean }
export interface Material {
  kind: 'page' | 'bili' | 'search' | 'bili-info' | 'bili-comments' | 'site-search'; key: string; source: string; title: string;
  scope: Record<string, string | number | boolean>;
  units: Unit[];
  links?: Record<string, string>;
  sourceTruncated?: boolean; truncationReason?: string;
  nextBatch?: number;
  more?: TiebaMore;
  sentenceTimes?: Array<{ from: number; to: number }>;
  metadataTruncated?: string[];
  image?: { bytes: Uint8Array; mime: string; name: string; fallbackText: string };
  pdf?: Uint8Array;
}
interface Snapshot { material: Material; size: number; expiresAtMs: number; nextBatchCursor?: string }
interface Position { id: string; unit: number; offset: number }
/** Adapted from Cortico src/protocol/open-responses/tokens.ts, MIT, Phantivia. */
export function estimateTokens(text: string): number {
  let weighted = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    weighted += ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3000 && code <= 0x30ff)
      || (code >= 0xff00 && code <= 0xffef)) ? 6 : 3;
  }
  return Math.ceil(weighted / 10);
}

const clip = (value: string, count: number) => [...value].slice(0, count).join('');
export class SnapshotCache {
  private readonly signingKey = randomBytes(32);
  private readonly snapshots = new Map<string, Snapshot>();
  private bytes = 0;
  constructor(private readonly now: () => number = Date.now) {}

  clear(): void { this.snapshots.clear(); this.bytes = 0; }
  get sizeBytes(): number { return this.bytes; }

  put(input: Material, config: SurfingConfigSection): string {
    this.trim(config.cache.maxBytes);
    const material = structuredClone(input);
    let remaining = config.reading.maxSourceChars;
    const units: Unit[] = [];
    const links: Record<string, string> = {};
    for (const unit of material.units) {
      const source = unit.kind === 'text' ? unit.text : JSON.stringify(unit.value);
      const chars = [...source];
      let taken = Math.min(chars.length, remaining);
      let linkChars = 0;
      const spans: LinkSpan[] = [];
      if (unit.kind === 'text') {
        for (const span of unit.links ?? []) {
          if (span.from >= taken) break;
          const url = material.links![span.id];
          const cost = links[span.id] ? 0 : [...url].length;
          if (span.to + linkChars + cost > remaining) { taken = span.from; break; }
          links[span.id] = url;
          linkChars += cost;
          taken = Math.min(chars.length, remaining - linkChars);
          spans.push(span);
        }
        if (taken) units.push({ ...unit, text: chars.slice(0, taken).join(''), links: spans.length ? spans : undefined });
      } else if (taken === chars.length) units.push(unit);
      if (taken < chars.length) {
        material.sourceTruncated = true;
        material.truncationReason = 'source_chars';
        break;
      }
      remaining -= taken + linkChars;
    }
    material.units = units;
    if (material.links) material.links = links;
    const metadataTruncated: string[] = [];
    if ([...material.title].length > 100) metadataTruncated.push('title');
    material.title = clip(material.title, 100);
    const scope = Object.entries(material.scope);
    if (scope.length > 20) metadataTruncated.push('scope');
    material.scope = Object.fromEntries(scope.slice(0,20).map(([key,value])=>{
      if (typeof value !== 'string') return [key,value];
      const limited = clip(value,key==='query'?240:120);
      if (limited !== value) metadataTruncated.push('scope.'+key);
      return [key,limited];
    }));
    if (metadataTruncated.length) material.metadataTruncated = metadataTruncated;
    const { image, pdf, ...textMaterial } = material;
    const size = Buffer.byteLength(JSON.stringify({ ...textMaterial, ...(image ? { image: { ...image, bytes: undefined } } : {}) }))
      + (image?.bytes.byteLength ?? 0) + (pdf?.byteLength ?? 0);
    if (size > config.cache.maxBytes) throw new ReadError('source_limit', '单份材料超出缓存上限，无法保存续读快照。');
    this.trim(config.cache.maxBytes - size);
    const id = randomBytes(12).toString('hex');
    this.snapshots.set(id, {
      material, size, expiresAtMs: this.now() + config.cache.ttlMs,
    });
    this.bytes += size;
    return this.encode({ id, unit: 0, offset: 0 });
  }

  // Pocket uses a compact JSON projection, with separate offsets for body and cards.
  view(cursor:string, expectedKey:string, config:SurfingConfigSection) {
    this.trim(config.cache.maxBytes);
    const {id,unit,offset}=this.decode(cursor);
    const snapshot=this.snapshots.get(id);
    if(!snapshot)throw new ReadError('cursor_expired','快照已释放，请重新读取。');
    if(snapshot.material.key!==expectedKey)throw new ReadError('cursor_mismatch','游标与来源不匹配。');
    const {material}=snapshot;
    const ref=this.encode({id,unit:0,offset:0});
    return {material,ref,offset,row:unit,after:(row:number,at:number)=>this.encode({id,unit:row,offset:at}),
      batch:this.encode({id,unit:-1,offset:0})};
  }

  pageCursor(pageRef: string, cursor: string | undefined, config: SurfingConfigSection): { key: string; cursor: string } {
    const { id, snapshot } = this.pageSnapshot(pageRef, config);
    if (cursor && this.decode(cursor).id !== id)
      throw new ReadError('cursor_mismatch', '游标与网页引用不匹配，请使用该页回执中的 pageRef。');
    return { key: snapshot.material.key, cursor: cursor ?? pageRef };
  }

  source(pageRef: string, config: SurfingConfigSection): { url: string; pdf?: Uint8Array } {
    const { material } = this.pageSnapshot(pageRef, config).snapshot;
    if (material.kind !== 'page') throw new ReadError('invalid_input', '搜索回执需用 linkId 打开具体链接后再选择阅读模式。');
    return { url: material.source, pdf: material.pdf };
  }

  link(pageRef: string, linkId: string, config: SurfingConfigSection): string | { more: TiebaMore; key: string; cursor: string } {
    const { id, snapshot: { material } } = this.pageSnapshot(pageRef, config);
    if (material.more?.id === linkId)
      return { more: material.more, key: material.key, cursor: this.encode({ id, unit: -1, offset: 0 }) };
    const url = material.links?.[linkId];
    if (!url) throw new ReadError('invalid_input', '该快照没有此链接编号，请使用回执中的编号。');
    return url;
  }

  private pageSnapshot(pageRef: string, config: SurfingConfigSection): { id: string; snapshot: Snapshot } {
    this.trim(config.cache.maxBytes);
    const position = this.decode(pageRef);
    const snapshot = this.snapshots.get(position.id);
    if (!snapshot) throw new ReadError('cursor_expired', '引用已到期或被释放，请重新读取或搜索。');
    if (position.unit !== 0 || position.offset !== 0 || !['page', 'site-search'].includes(snapshot.material.kind))
      throw new ReadError('cursor_mismatch', '需要网页或搜索回执中的 pageRef。');
    this.snapshots.delete(position.id);
    this.snapshots.set(position.id, snapshot);
    return { id: position.id, snapshot };
  }

  nextBatch(cursor: string, expectedKey: string, config: SurfingConfigSection): { position: number; cursor?: string } | undefined {
    this.trim(config.cache.maxBytes);
    const position = this.decode(cursor);
    const snapshot = this.snapshots.get(position.id);
    if (!snapshot) throw new ReadError('cursor_expired', '续读快照已到期，请重新读取。');
    if (snapshot.material.key !== expectedKey) throw new ReadError('cursor_mismatch', '游标与工具或目标不匹配。');
    if (position.unit === -1 && snapshot.material.nextBatch !== undefined && !snapshot.material.sourceTruncated) {
      if (snapshot.nextBatchCursor) {
        const child = this.decode(snapshot.nextBatchCursor);
        if (!this.snapshots.has(child.id)) throw new ReadError('cursor_expired', '后续快照已释放，请重新读取。');
      }
      return { position: snapshot.material.nextBatch, cursor: snapshot.nextBatchCursor };
    }
    return undefined;
  }

  rememberNextBatch(cursor: string, nextCursor: string): void {
    const position = this.decode(cursor);
    const snapshot = this.snapshots.get(position.id);
    if (snapshot) snapshot.nextBatchCursor = nextCursor;
  }

  private trim(maxBytes: number): void {
    for (const [id, snapshot] of this.snapshots) {
      if (snapshot.expiresAtMs <= this.now()) { this.bytes -= snapshot.size; this.snapshots.delete(id); }
    }
    while (this.bytes > maxBytes && this.snapshots.size) {
      const [id, snapshot] = this.snapshots.entries().next().value!;
      this.bytes -= snapshot.size; this.snapshots.delete(id);
    }
  }

  private encode(position: Position): string {
    const value = Buffer.from(`${position.id}:${position.unit}:${position.offset}`).toString('base64url');
    return value + '.' + createHmac('sha256', this.signingKey).update(value).digest().subarray(0, 12).toString('base64url');
  }

  private decode(cursor: string): Position {
    if (typeof cursor !== 'string' || cursor.length > 256) throw new ReadError('cursor_expired', '无效的网页引用或续读游标。');
    const [value, signature] = cursor.split('.');
    if(!/^[\w-]+\.[\w-]{16}$/.test(cursor)) throw new ReadError('cursor_expired','无效的续读游标。');
    const expected = createHmac('sha256', this.signingKey).update(value ?? '').digest().subarray(0, 12);
    const actual = Buffer.from(signature ?? '', 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new ReadError('cursor_expired', '无效或其他实例的网页引用或续读游标。');
    const [id, unit, offset] = Buffer.from(value, 'base64url').toString().split(':');
    return { id, unit: Number(unit), offset: Number(offset) };
  }
}
