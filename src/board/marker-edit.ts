// 仕上がりの表示で選んだ範囲を、元のHTMLの位置に当ててマーカーを付け外しする。
// 表示はHTMLをブラウザが組んだもの。文字ノードと要素の並びがHTMLの文字と開始タグの並びに一致するときだけ扱う。

import { addMarker, markerColorOf, recolorMarker, removeMarker, textSegments, tokenize, type MarkerColor } from '../prompt/markers';

export type MarkerAction = MarkerColor | 'remove';

function textNodes(container: Element): Text[] {
  const walker = container.ownerDocument.createTreeWalker(container, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

interface Layout {
  readonly texts: readonly Text[];
  readonly elements: readonly Element[];
  /** 要素ごとの開始タグ */
  readonly tags: readonly string[];
}

/** 表示が html どおりに組まれているかを確かめる。ずれていれば位置を当てられないので断る */
function layoutOf(container: Element, html: string): Layout {
  const texts = textNodes(container);
  const segments = textSegments(html);
  const elements = [...container.querySelectorAll('*')];
  const tags = tokenize(html).filter((token) => token.kind === 'tag' && !token.closing);
  const matches = texts.length === segments.length
    && texts.every((node, index) => node.data === segments[index]!.text)
    && elements.length === tags.length
    && elements.every((element, index) => element.localName === tags[index]!.name);
  if (!matches) throw new Error('このHTMLは表示との対応が取れないため、マーカーを付け外しできません');
  return { texts, elements, tags: tags.map((token) => token.raw) };
}

/** node を含むマーカーの要素番号。マーカーの中でなければ null */
function markerIndexOf(layout: Layout, container: Element, node: Node): number | null {
  // iframe の中のノードは別の window のものなので、instanceof ではなく nodeType で見る
  let element: Element | null = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  while (element !== null && element !== container) {
    const index = layout.elements.indexOf(element);
    if (index >= 0 && markerColorOf(layout.tags[index]!) !== null) return index;
    element = element.parentElement;
  }
  return null;
}

const CROSSING = 'マーカーの境目をまたいで選べません。マーカーの中だけ、または外だけを選んでください';

/**
 * 選んだ範囲が触れているマーカー。中だけを選んでいればそのマーカーを返す。
 * 外の文字まで選んでいるときは、選んだ範囲とマーカーのどちらを扱うか決められないので断る(はみ出しが改行などの空白だけなら中とみなす)
 */
function touchedMarker(layout: Layout, container: Element, range: Range): number | null {
  const start = markerIndexOf(layout, container, range.startContainer);
  const end = markerIndexOf(layout, container, range.endContainer);
  if (start === null && end === null) return null;
  if (start !== null && end !== null && start !== end) throw new Error(CROSSING);
  const marker = (start ?? end)!;
  const element = layout.elements[marker]!;
  // 選んだ範囲のうちマーカーの中の部分。外にはみ出した文字が空白だけかを、全体との差で見る
  const inside = element.ownerDocument.createRange();
  inside.selectNodeContents(element);
  if (range.compareBoundaryPoints(Range.START_TO_START, inside) > 0) inside.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, inside) < 0) inside.setEnd(range.endContainer, range.endOffset);
  const nonSpace = (text: string): number => text.replace(/\s/g, '').length;
  if (nonSpace(range.toString()) !== nonSpace(inside.toString())) throw new Error(CROSSING);
  return marker;
}

/**
 * 選んだ範囲にマーカーを引く、または選んだ位置のマーカーの色を変える・外す。新しいHTMLを返す。
 * 引くときは1つの文字の並びの中(リンクや別のマーカーをまたがない範囲)だけを受け付ける
 */
export function applyMarker(container: Element, html: string, range: Range, action: MarkerAction): string {
  const layout = layoutOf(container, html);
  const marker = touchedMarker(layout, container, range);
  if (marker !== null) return action === 'remove' ? removeMarker(html, marker) : recolorMarker(html, marker, action);
  if (action === 'remove') throw new Error('外すマーカーの上を選んでください');
  if (range.startContainer.nodeType !== Node.TEXT_NODE || range.collapsed) throw new Error('マーカーを引く文字を選んでください');
  const start = range.startContainer as Text;
  // 段落の終わりまで選ぶと、終わりが次の要素の頭になる。はみ出した分が改行などの空白だけなら、最初の文字の並びの終わりまでとみなす
  const rest = start.data.slice(range.startOffset);
  const selected = range.toString();
  const to = range.endContainer === start ? range.endOffset
    : selected.startsWith(rest) && selected.slice(rest.length).trim() === '' ? start.data.length : null;
  if (to === null) throw new Error('マーカーはリンクや装飾をまたがず、1つの文の中で選んでください');
  const segment = layout.texts.indexOf(start);
  if (segment < 0) throw new Error('マーカーを引く文字を選んでください');
  return addMarker(html, segment, range.startOffset, to, action);
}
