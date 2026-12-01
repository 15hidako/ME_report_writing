// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { markerOpenTag } from '../prompt/markers';
import { applyMarker } from './marker-edit';

const YELLOW = markerOpenTag('yellow');
const ORANGE = markerOpenTag('orange');

function mount(html: string): HTMLElement {
  document.body.innerHTML = `<div data-part="freeHtml">${html}</div>`;
  return document.querySelector<HTMLElement>('[data-part]')!;
}

function rangeOf(startNode: Node, startOffset: number, endNode: Node = startNode, endOffset = startOffset): Range {
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

describe('仕上がりで選んだ範囲のマーカー', () => {
  const HTML = '<p>導入。</p>\n<p>最後は求められるまま2回戦。追加なし。</p>\n<p>店は<a href="u">こちら</a>です。</p>';

  it('選んだ文字にマーカーを引く', () => {
    const root = mount(HTML);
    const text = root.querySelectorAll('p')[1]!.firstChild!;
    expect(applyMarker(root, HTML, rangeOf(text, 0, text, 14), 'yellow'))
      .toContain(`<p>${YELLOW}最後は求められるまま2回戦。</span>追加なし。</p>`);
  });

  it('段落の終わりまで選んで終わりが次の要素に入っても、その段落の終わりまでとみなす', () => {
    const root = mount(HTML);
    const [, second, third] = [...root.querySelectorAll('p')];
    const text = second!.firstChild as Text;
    expect(applyMarker(root, HTML, rangeOf(text, 10, third!, 0), 'orange'))
      .toContain(`<p>最後は求められるまま${ORANGE}2回戦。追加なし。</span></p>`);
  });

  it('リンクをまたぐ範囲は断る', () => {
    const root = mount(HTML);
    const third = root.querySelectorAll('p')[2]!;
    expect(() => applyMarker(root, HTML, rangeOf(third.firstChild!, 0, third.lastChild!, 2), 'yellow')).toThrow('またがず');
  });

  it('マーカーの上を選べば、色を変えたり外したりする', () => {
    const html = `<p>${YELLOW}山場</span>の後。</p>`;
    const root = mount(html);
    const inner = root.querySelector('span')!.firstChild!;
    expect(applyMarker(root, html, rangeOf(inner, 1), 'orange')).toBe(`<p>${ORANGE}山場</span>の後。</p>`);
    expect(applyMarker(root, html, rangeOf(inner, 0, inner, 2), 'remove')).toBe('<p>山場の後。</p>');
  });

  it('マーカーの外から中まで選んだときは、既存のマーカーを書き換えずに断る', () => {
    const html = `<p>前置き ${YELLOW}既存</span> 後</p>\n<p>${ORANGE}別</span></p>`;
    const root = mount(html);
    const outer = root.querySelector('p')!.firstChild!;
    const [inner, other] = [...root.querySelectorAll('span')].map((span) => span.firstChild!);
    expect(() => applyMarker(root, html, rangeOf(outer, 0, inner!, 1), 'orange')).toThrow('境目をまたいで');
    expect(() => applyMarker(root, html, rangeOf(outer, 0, inner!, 1), 'remove')).toThrow('境目をまたいで');
    expect(() => applyMarker(root, html, rangeOf(inner!, 0, other!, 1), 'remove')).toThrow('境目をまたいで');
  });

  it('マーカーの中から段落の終わりまで選んでも、はみ出しが改行だけならそのマーカーを扱う', () => {
    const html = `<p>${YELLOW}山場</span></p>\n<p>次</p>`;
    const root = mount(html);
    const inner = root.querySelector('span')!.firstChild!;
    expect(applyMarker(root, html, rangeOf(inner, 0, root.querySelectorAll('p')[1]!, 0), 'remove')).toBe('<p>山場</p>\n<p>次</p>');
  });

  it('マーカーのない所で外そうとしたら知らせる', () => {
    const root = mount(HTML);
    const text = root.querySelector('p')!.firstChild!;
    expect(() => applyMarker(root, HTML, rangeOf(text, 0, text, 2), 'remove')).toThrow('外すマーカー');
  });

  it('表示がHTMLの並びと合わないときは書き換えない', () => {
    const root = mount('<p>段落</p>');
    const text = root.querySelector('p')!.firstChild!;
    expect(() => applyMarker(root, '<p>段落を直した</p>', rangeOf(text, 0, text, 1), 'yellow')).toThrow('対応が取れない');
    expect(() => applyMarker(root, '<div>段落</div>', rangeOf(text, 0, text, 1), 'yellow')).toThrow('対応が取れない');
  });
});
