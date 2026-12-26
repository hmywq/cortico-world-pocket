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
}
export function estimateTokens(text: string): number {
  let weighted = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    weighted += ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3000 && code <= 0x30ff)
      || (code >= 0xff00 && code <= 0xffef)) ? 6 : 3;
  }
  return Math.ceil(weighted / 10);
}
