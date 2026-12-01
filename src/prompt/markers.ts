// 投稿用HTMLのマーカー(半分塗りの強調)を、ボードから付け外しする規則。
// マーカーは本人が引くもの。ボードはHTMLのこの部品だけを書き換え、開発サーバーは付け外し以外の変更を断る(scripts/local-data.mjs)。
// 開発サーバーが Node で直接読むので、ほかのファイルを import しない。

export const MARKER_COLORS = { yellow: '#ffe066', orange: '#ffd8a8' } as const;
export type MarkerColor = keyof typeof MARKER_COLORS;

/** decoration.ts のマーカーの部品と同じ書き方 */
export function markerOpenTag(color: MarkerColor): string {
  return `<span style="background: linear-gradient(transparent 60%, ${MARKER_COLORS[color]} 60%);">`;
}

const MARKER_TAG = /^<span\s+style="\s*background:\s*linear-gradient\(\s*transparent 60%,\s*(#[0-9a-fA-F]{6}) 60%\s*\);?\s*"\s*>$/;

/** マーカーの開始タグなら色を返す */
export function markerColorOf(tag: string): MarkerColor | null {
  const hex = MARKER_TAG.exec(tag)?.[1]?.toLowerCase();
  if (hex === undefined) return null;
  const found = (Object.keys(MARKER_COLORS) as MarkerColor[]).find((color) => MARKER_COLORS[color] === hex);
  return found ?? null;
}

export interface HtmlToken {
  readonly kind: 'tag' | 'text';
  /** HTMLの中の位置 [start, end) */
  readonly start: number;
  readonly end: number;
  readonly raw: string;
  /** tag のときだけ。小文字のタグ名 */
  readonly name: string;
  readonly closing: boolean;
}

const TAG = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;

/** タグと文字に分ける。コメントなどタグでない < は文字として扱う */
export function tokenize(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  let last = 0;
  const text = (start: number, end: number): void => {
    if (end > start) tokens.push({ kind: 'text', start, end, raw: html.slice(start, end), name: '', closing: false });
  };
  for (const match of html.matchAll(TAG)) {
    const start = match.index;
    text(last, start);
    const raw = match[0];
    tokens.push({ kind: 'tag', start, end: start + raw.length, raw, name: match[1]!.toLowerCase(), closing: raw.startsWith('</') });
    last = start + raw.length;
  }
  text(last, html.length);
  return tokens;
}

/** 開始タグごとに、対応する終了タグの位置を探す。マーカーは span なので span の入れ子だけ数える */
function closingIndex(tokens: readonly HtmlToken[], openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.kind !== 'tag' || token.name !== 'span') continue;
    depth += token.closing ? -1 : 1;
    if (depth === 0) return i;
  }
  throw new Error('マーカーの終わりが見つかりません');
}

/** マーカーを外したHTML。ボードからの書き込みが、マーカーの付け外しだけかを比べるのに使う */
export function withoutMarkers(html: string): string {
  const tokens = tokenize(html);
  const drop = new Set<number>();
  tokens.forEach((token, index) => {
    if (token.kind === 'tag' && token.name === 'span' && !token.closing && markerColorOf(token.raw) !== null) {
      drop.add(index);
      drop.add(closingIndex(tokens, index));
    }
  });
  return tokens.filter((_, index) => !drop.has(index)).map((token) => token.raw).join('');
}

const NAMED: Readonly<Record<string, string>> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ENTITY = /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/y;

export interface TextSegment {
  /** ブラウザが文字として見せる中身 */
  readonly text: string;
  /** text の i 文字目(i = text.length は末尾)が、HTMLのどの位置か */
  readonly offsets: readonly number[];
}

/** 文字の並びを、実体参照をほどいた形にし、各文字のHTML上の位置を添える */
function decodeSegment(token: HtmlToken): TextSegment {
  let text = '';
  const offsets: number[] = [];
  let i = 0;
  while (i < token.raw.length) {
    ENTITY.lastIndex = i;
    const entity = ENTITY.exec(token.raw);
    const body = entity?.[1];
    const decoded = body === undefined ? undefined
      : body.startsWith('#x') ? String.fromCodePoint(parseInt(body.slice(2), 16))
        : body.startsWith('#') ? String.fromCodePoint(parseInt(body.slice(1), 10))
          : NAMED[body];
    if (entity !== null && decoded !== undefined) {
      for (const char of decoded) {
        for (let k = 0; k < char.length; k += 1) offsets.push(token.start + i);
        text += char;
      }
      i += entity[0].length;
    } else {
      offsets.push(token.start + i);
      text += token.raw[i]!;
      i += 1;
    }
  }
  offsets.push(token.end);
  return { text, offsets };
}

/** HTMLの文字の並びを順に。ブラウザの文字ノードと同じ順に並ぶ */
export function textSegments(html: string): TextSegment[] {
  return tokenize(html).filter((token) => token.kind === 'text').map(decodeSegment);
}

/** 開始タグの名前を順に。ブラウザの要素と同じ順に並ぶ */
export function elementNames(html: string): string[] {
  return tokenize(html).filter((token) => token.kind === 'tag' && !token.closing).map((token) => token.name);
}

/** segment 番目の文字の並びの [from, to) にマーカーを引く */
export function addMarker(html: string, segment: number, from: number, to: number, color: MarkerColor): string {
  const target = textSegments(html)[segment];
  if (target === undefined || from < 0 || to > target.text.length || from >= to) throw new Error('マーカーを引く範囲が正しくありません');
  if (target.text.slice(from, to).trim() === '') throw new Error('文字を選んでからマーカーを引いてください');
  const start = target.offsets[from]!;
  const end = target.offsets[to]!;
  return `${html.slice(0, start)}${markerOpenTag(color)}${html.slice(start, end)}</span>${html.slice(end)}`;
}

/** element 番目の要素(マーカー)の位置 */
function markerAt(html: string, element: number): { tokens: HtmlToken[]; open: number; close: number } {
  const tokens = tokenize(html);
  const starts = tokens.flatMap((token, index) => (token.kind === 'tag' && !token.closing ? [index] : []));
  const open = starts[element] ?? -1;
  const token = tokens[open];
  if (token === undefined || token.name !== 'span' || markerColorOf(token.raw) === null) throw new Error('マーカーが見つかりません');
  return { tokens, open, close: closingIndex(tokens, open) };
}

/** element 番目の要素(マーカー)を外す。中の文字は残す */
export function removeMarker(html: string, element: number): string {
  const { tokens, open, close } = markerAt(html, element);
  return tokens.filter((_, index) => index !== open && index !== close).map((token) => token.raw).join('');
}

/** element 番目の要素(マーカー)の色を変える */
export function recolorMarker(html: string, element: number, color: MarkerColor): string {
  const { tokens, open } = markerAt(html, element);
  return tokens.map((token, index) => (index === open ? markerOpenTag(color) : token.raw)).join('');
}
