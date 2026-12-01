import { describe, expect, it } from 'vitest';
import { DECORATION_PARTS } from './decoration';
import { MARKUP_RULES } from './markup-prompt';
import {
  addMarker, markerColorOf, markerOpenTag, recolorMarker, removeMarker, textSegments, withoutMarkers,
} from './markers';

const YELLOW = markerOpenTag('yellow');
const ORANGE = markerOpenTag('orange');

describe('マーカー', () => {
  it('装飾の見本と同じ書き方で引く', () => {
    const sample = DECORATION_PARTS.find((part) => part.name === 'マーカー')!.html;
    expect(sample).toContain(`${YELLOW}要点</span>`);
    expect(sample).toContain(`${ORANGE}結果</span>`);
  });

  it('マーカーの開始タグだけを色で見分ける', () => {
    expect(markerColorOf(YELLOW)).toBe('yellow');
    expect(markerColorOf('<span style="background: linear-gradient(transparent 60%, #FFD8A8 60%)">')).toBe('orange');
    expect(markerColorOf('<span style="color: #f59f00;">')).toBeNull();
    expect(markerColorOf('<span style="background: linear-gradient(transparent 60%, #ffc9dc 60%);">')).toBeNull();
  });

  it('文字の並びの範囲にマーカーを引く。実体参照はほどいた文字で数える', () => {
    const html = '<p>A&amp;B は最高だった。</p><p>&nbsp;</p>';
    expect(textSegments(html).map((segment) => segment.text)).toEqual(['A&B は最高だった。', ' ']);
    expect(addMarker(html, 0, 2, 10, 'yellow')).toBe(`<p>A&amp;${YELLOW}B は最高だった</span>。</p><p>&nbsp;</p>`);
    expect(addMarker(html, 0, 0, 3, 'orange')).toBe(`<p>${ORANGE}A&amp;B</span> は最高だった。</p><p>&nbsp;</p>`);
  });

  it('空白だけや範囲外には引かない', () => {
    expect(() => addMarker('<p>a b</p>', 0, 1, 2, 'yellow')).toThrow('文字を選んで');
    expect(() => addMarker('<p>ab</p>', 0, 1, 5, 'yellow')).toThrow('範囲');
    expect(() => addMarker('<p>ab</p>', 3, 0, 1, 'yellow')).toThrow('範囲');
  });

  it('要素番号で指したマーカーを外し、色を変える。中の文字とほかの span は残す', () => {
    const html = `<p>前<span style="color: #f59f00;">★</span>${YELLOW}読みどころ</span>後</p>`;
    expect(removeMarker(html, 2)).toBe('<p>前<span style="color: #f59f00;">★</span>読みどころ後</p>');
    expect(recolorMarker(html, 2, 'orange')).toBe(`<p>前<span style="color: #f59f00;">★</span>${ORANGE}読みどころ</span>後</p>`);
    expect(() => removeMarker(html, 1)).toThrow('マーカーが見つかりません');
  });

  it('マーカーの付け外しだけの違いなら、外した形が一致する', () => {
    const base = '<p>前<a href="x">店</a>後</p><p>次</p>';
    const marked = `<p>前<a href="x">${YELLOW}店</span></a>後</p><p>${ORANGE}次</span></p>`;
    expect(withoutMarkers(marked)).toBe(base);
    expect(withoutMarkers(`<p>前<a href="x">店</a>後!</p><p>次</p>`)).not.toBe(base);
    expect(withoutMarkers(`<p>${YELLOW}前<span style="color: #f59f00;">★</span></span></p>`))
      .toBe('<p>前<span style="color: #f59f00;">★</span></p>');
  });
});

describe('マークアップの規則', () => {
  it('マーカーを足させず、本人が引いたマーカーを作り直しても残させる', () => {
    expect(MARKUP_RULES).toContain('こちらで読みどころを選んで足さない');
    expect(MARKUP_RULES).toContain('同じ言葉に同じ色で残す');
    expect(MARKUP_RULES).not.toContain('読みどころになる短い一言にだけマーカー');
  });
});
