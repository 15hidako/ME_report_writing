// Canvasベースのサムネイルジェネレーター。
// シリーズ統一デザイン(同一レイアウト・配色プリセット差し替え)でブランド認知を作る。

export interface ThumbnailInput {
  readonly area: string;          // 例: 恵比寿・中目黒
  readonly shopName: string;      // 名前公開型だけで使う
  readonly therapistName: string; // 名前公開型だけで使う
  readonly hook: string;          // 例: 圧強KWKWテクでSKR不可避(概要型だけで使う)
}

/**
 * names: 無料部分で店名・セラピスト名を出し、有料部分で詳細レビューを売る型
 * summary: 無料部分では体験の概要だけを出し、有料部分で店名・セラピスト名と詳細を明かす型
 */
export type ThumbnailLayout = 'names' | 'summary';

export const LAYOUTS: readonly { readonly id: ThumbnailLayout; readonly name: string }[] = [
  { id: 'names', name: '名前公開' },
  { id: 'summary', name: '概要' },
];

export interface Palette {
  readonly name: string;
  readonly bgFrom: string;
  readonly bgTo: string;
  readonly accent: string;
  readonly text: string;
}

export const PALETTES: readonly Palette[] = [
  { name: 'ナイトネオン', bgFrom: '#12081f', bgTo: '#3b1060', accent: '#ff4d8d', text: '#ffffff' },
  { name: 'ディープブルー', bgFrom: '#071630', bgTo: '#0e3a68', accent: '#ffc93c', text: '#ffffff' },
  { name: 'ワインレッド', bgFrom: '#2a0710', bgTo: '#6e1030', accent: '#ffb454', text: '#ffffff' },
  { name: 'モノトーン', bgFrom: '#101010', bgTo: '#2e2e2e', accent: '#e8c66a', text: '#ffffff' },
];

/**
 * 記事の型とHP表記の年齢から、優先して選ぶ配色の番号を返す(2026-12-01 本人指示)。
 * 概要型(体験内容起点)はモノトーン。名前公開型(セラピスト起点)は25歳以下ブルー、26〜30歳ネオン、31歳以上レッド。
 * 名前公開型で年齢が分からなければ null を返し、今の配色を保つ。
 */
export function preferredPaletteIndex(layout: ThumbnailLayout, hpAge: number | null): number | null {
  const name = layout === 'summary' ? 'モノトーン'
    : hpAge === null ? null
    : hpAge <= 25 ? 'ディープブルー'
    : hpAge <= 30 ? 'ナイトネオン'
    : 'ワインレッド';
  if (name === null) return null;
  const index = PALETTES.findIndex((palette) => palette.name === name);
  if (index < 0) throw new Error(`配色「${name}」が見つかりません`);
  return index;
}

// wakustのトップ画像は縦:横=2:3の横長。クリエイターガイドの「600✕900、1000✕1500」は縦✕横の表記で、
// 記事ページの実画像は1024×683、一覧の表示枠は232×158だった。
export const THUMB_W = 1500;
export const THUMB_H = 1000;

const MARGIN_X = 110;
const TEXT_W = THUMB_W - MARGIN_X * 2;
const TOP_MARGIN = 96;
const FRAME_OUTER = 34;
const FRAME_INNER = 46;
const GRAIN_SEED = 7;
const GRAIN_TILE = 250;
// 折り返し候補: 区切り文字の直後と、英数字の並び(SKR、#7等)の直前。英数字の途中と直後(Eカップ等)では切らない
const BREAK_AFTER = /(?<=[・、。\s])|(?<![A-Za-z0-9#])(?=[A-Za-z0-9#])/u;

export type MeasureText = (text: string) => number;

interface Wrapped {
  readonly lines: string[];
  /** 折り返し候補以外の位置(語の途中)で分割したか */
  readonly brokeWord: boolean;
}

/** 1段落を前から詰めて折り返す。収まらない語は文字単位で分割する */
function wrapGreedy(tokens: readonly string[], maxWidth: number, measure: MeasureText): Wrapped {
  const lines: string[] = [];
  let line = '';
  let brokeWord = false;
  const push = (): void => {
    const trimmed = line.trim();
    if (trimmed !== '') lines.push(trimmed);
    line = '';
  };
  for (const token of tokens) {
    if (measure((line + token).trimEnd()) <= maxWidth) {
      line += token;
      continue;
    }
    push();
    for (const ch of token) {
      if (line !== '' && measure(line + ch) > maxWidth) {
        brokeWord = true;
        push();
      }
      line += ch;
    }
  }
  push();
  return { lines, brokeWord };
}

// 行の長さをそろえるときに試す分け方の上限。超える長文は前から詰めた結果のまま使う
const MAX_BALANCE_CANDIDATES = 2000;

function countCombinations(n: number, k: number): number {
  let c = 1;
  for (let i = 0; i < k; i += 1) c = (c * (n - i)) / (i + 1);
  return c;
}

/**
 * 前から詰めたときと同じ行数のまま、折り返し候補の位置で分け直して各行の長さをそろえる。
 * 最も長い行が短い分け方を選び、同じなら最も短い行が長い分け方を選ぶ。
 */
function balanceLines(
  tokens: readonly string[], lineCount: number, maxWidth: number, measure: MeasureText,
): string[] | undefined {
  const gaps = tokens.length - 1;
  const cuts = lineCount - 1;
  if (cuts <= 0 || cuts > gaps || countCombinations(gaps, cuts) > MAX_BALANCE_CANDIDATES) return undefined;

  const widthOf = (from: number, to: number): number => measure(tokens.slice(from, to).join('').trim());
  let best: { readonly ends: readonly number[]; readonly max: number; readonly min: number } | undefined;
  const search = (start: number, ends: readonly number[]): void => {
    if (ends.length === cuts) {
      const all = [...ends, tokens.length];
      const widths = all.map((end, i) => widthOf(i === 0 ? 0 : all[i - 1]!, end));
      if (widths.some((w) => w > maxWidth || w === 0)) return;
      const max = Math.max(...widths);
      const min = Math.min(...widths);
      if (best === undefined || max < best.max || (max === best.max && min > best.min)) best = { ends, max, min };
      return;
    }
    // 残りの行に少なくとも1語ずつ残す
    for (let end = start + 1; end <= tokens.length - (cuts - ends.length); end += 1) {
      search(end, [...ends, end]);
    }
  };
  search(0, []);
  if (best === undefined) return undefined;
  const all = [...best.ends, tokens.length];
  return all.map((end, i) => tokens.slice(i === 0 ? 0 : all[i - 1]!, end).join('').trim());
}

function wrapParagraph(paragraph: string, maxWidth: number, measure: MeasureText, balance: boolean): Wrapped {
  const tokens = paragraph.split(BREAK_AFTER).filter((token) => token !== '');
  const greedy = wrapGreedy(tokens, maxWidth, measure);
  if (!balance || greedy.brokeWord) return greedy;
  const balanced = balanceLines(tokens, greedy.lines.length, maxWidth, measure);
  return balanced === undefined ? greedy : { lines: balanced, brokeWord: false };
}

/**
 * 改行文字で必ず改行し、各段落を折り返す。
 * balance が false なら前から詰めるだけにする。行数と語の分割の有無は balance によらず同じ
 */
function wrapTokens(text: string, maxWidth: number, measure: MeasureText, balance = true): Wrapped {
  const wrapped = text.split('\n').map((paragraph) => wrapParagraph(paragraph, maxWidth, measure, balance));
  return {
    lines: wrapped.flatMap((w) => w.lines),
    brokeWord: wrapped.some((w) => w.brokeWord),
  };
}

/**
 * 改行文字で必ず改行し、区切り文字(・、。空白)の直後と英数字の並びの直前を優先して折り返す。
 * 行数は前から詰めたときと同じにし、各行の長さをそろえる。収まらない語は文字単位で分割する。
 */
export function wrapText(text: string, maxWidth: number, measure: MeasureText): string[] {
  return wrapTokens(text, maxWidth, measure).lines;
}

/** 入力欄で改行位置を指定するスラッシュ(/ ／)を改行文字に置き換える。空の行は除く */
export function manualLineBreaks(text: string): string {
  return text.split(/[/／]/u).map((part) => part.trim()).filter((part) => part !== '').join('\n');
}

export interface TextBlock {
  readonly lines: readonly string[];
  readonly size: number;
  readonly lineHeight: number;
}

export interface BlockSpec {
  readonly basePx: number;
  readonly minPx: number;
  readonly maxLines: number;
  readonly maxHeight?: number;
  readonly lineRatio: number;
}

const ELLIPSIS = '…';
const GOTHIC = `'Hiragino Sans', 'Yu Gothic', 'Noto Sans JP', sans-serif`;
const MINCHO = `'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif`;
// シリーズ名。投稿する画像には通し番号を載せない(番号はローカルの記録だけに残す)
const SERIES_NAME = 'メンズエステ体験談';

/** 末尾を「…」に置き換えて幅に収める。 */
function ellipsize(line: string, maxWidth: number, measure: MeasureText): string {
  const chars = [...line];
  while (chars.length > 0 && measure(chars.join('') + ELLIPSIS) > maxWidth) chars.pop();
  return chars.join('') + ELLIPSIS;
}

/**
 * 行数と高さの上限に収まる最大の文字サイズを選ぶ。
 * 語の途中で切らずに収まるサイズを優先し、なければ語の分割を許す。
 * 最小サイズでも収まらない場合は、収まる行数で打ち切って末尾を「…」にする。上限を超えるブロックは返さない。
 */
export function fitLines(
  text: string, maxWidth: number, spec: BlockSpec, measureAt: (size: number) => MeasureText,
): TextBlock {
  // サイズを決めるまでは前から詰めるだけにし、行の長さをそろえるのは採用したサイズで1回だけ行う
  const layout = (size: number, balance = false): TextBlock & { readonly brokeWord: boolean } => ({
    ...wrapTokens(text, maxWidth, measureAt(size), balance),
    size,
    lineHeight: Math.round(size * spec.lineRatio),
  });
  const toBlock = ({ lines, size, lineHeight }: TextBlock): TextBlock => ({ lines, size, lineHeight });
  const lineLimit = (lineHeight: number): number => Math.max(0, Math.min(
    spec.maxLines,
    spec.maxHeight === undefined ? spec.maxLines : Math.floor(spec.maxHeight / lineHeight),
  ));

  let fallback: TextBlock | undefined;
  for (let size = spec.basePx; size > spec.minPx; size -= 4) {
    const block = layout(size);
    if (block.lines.length > lineLimit(block.lineHeight)) continue;
    if (!block.brokeWord) return toBlock(layout(size, true));
    fallback ??= toBlock(block);
  }
  if (fallback !== undefined) return fallback;

  const smallest = layout(spec.minPx);
  const limit = lineLimit(smallest.lineHeight);
  if (smallest.lines.length <= limit) return toBlock(smallest.brokeWord ? smallest : layout(spec.minPx, true));
  const kept = smallest.lines.slice(0, limit);
  const last = kept.pop();
  const lines = last === undefined ? [] : [...kept, ellipsize(last, maxWidth, measureAt(spec.minPx))];
  return { lines, size: smallest.size, lineHeight: smallest.lineHeight };
}

function fitBlock(
  ctx: CanvasRenderingContext2D, text: string, family: string, weight: string, spec: BlockSpec,
  maxWidth: number = TEXT_W,
): TextBlock {
  return fitLines(text, maxWidth, spec, (size) => {
    const font = `${weight} ${size}px ${family}`;
    return (t) => {
      ctx.font = font;
      return ctx.measureText(t).width;
    };
  });
}

/** topから下へ描画し、最終行の下端のy座標を返す。 */
function drawBlock(
  ctx: CanvasRenderingContext2D, block: TextBlock, family: string, weight: string, top: number,
  x: number = MARGIN_X,
): number {
  ctx.font = `${weight} ${block.size}px ${family}`;
  ctx.textBaseline = 'alphabetic';
  block.lines.forEach((line, i) => {
    ctx.fillText(line, x, top + block.size + i * block.lineHeight);
  });
  return top + block.lines.length * block.lineHeight;
}

/** 背景に薄く敷く写真。読み込めた画像を渡す */
export type WatermarkImage = ImageBitmap | HTMLImageElement;

export function drawThumbnail(
  canvas: HTMLCanvasElement, input: ThumbnailInput, palette: Palette, layout: ThumbnailLayout,
  watermark: WatermarkImage | null = null,
): void {
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('Canvas 2D contextを取得できませんでした');

  // 同じcanvasへ再描画しても前回の描画状態を持ち越さない
  ctx.save();
  try {
    drawBackground(ctx, palette, watermark);
    drawFrame(ctx, palette);
    const header = drawHeader(ctx, palette);
    if (layout === 'names') drawNamesBody(ctx, input, palette, header);
    else drawSummaryBody(ctx, input, palette, header);
  } finally {
    ctx.restore();
  }
}

function drawWithShadow(ctx: CanvasRenderingContext2D, draw: () => void): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowOffsetY = 6;
  ctx.shadowBlur = 18;
  draw();
  ctx.restore();
}

// 縦の配置規則: 位置は行ボックスではなく字面(ascent/descent)で測る。
// 下端の要素と短い線は、先頭行と二重線を上下反転した位置に置く。
// 本体の要素は指定の間隔で積み、二重線と下端の線の間で上下中央に置く。
const BODY_GAP = 64;
// 地域と、その下の店名・フックは一続きに読ませるため間を詰める
const AREA_GAP = 36;
const AREA_PX = 80;
const AREA_MIN_PX = 44;
// 長い店名で文字が縮んでも、地域名が店名より大きくならないようにする比率
const AREA_TO_SHOP = 0.8;
// 名前公開型の下端の定型文。地域名はこれより小さくしない
const TEASER_PX = 50;
const AREA_FLOOR_PX = TEASER_PX + 4;
const ACCENT_RULE_W = 120;
const ACCENT_RULE_H = 3;

/** 字面の高さを持ち、上端を指定して描ける要素 */
interface VBlock {
  readonly height: number;
  readonly draw: (top: number) => void;
}

interface HeaderMetrics {
  /** 字面の上端。下端の要素はキャンバス下端から同じ距離に置く */
  readonly textTop: number;
  /** 字面の下端から二重線の上端までの距離 */
  readonly ruleGap: number;
  /** 二重線の下端 */
  readonly ruleBottom: number;
}

const EMPTY_BLOCK: VBlock = { height: 0, draw: () => undefined };

function ascentOf(ctx: CanvasRenderingContext2D, text: string): number {
  return ctx.measureText(text).actualBoundingBoxAscent;
}

function descentOf(ctx: CanvasRenderingContext2D, text: string): number {
  return ctx.measureText(text).actualBoundingBoxDescent;
}

/** 折り返し済みのブロックを、1行目の字面の上端から最終行の字面の下端までの要素にする */
function textVBlock(
  ctx: CanvasRenderingContext2D, block: TextBlock, weight: string, fill: string, shadow = false,
): VBlock {
  const first = block.lines[0];
  const last = block.lines[block.lines.length - 1];
  if (first === undefined || last === undefined) return EMPTY_BLOCK;
  ctx.font = `${weight} ${block.size}px ${GOTHIC}`;
  const ascent = ascentOf(ctx, first);
  const height = ascent + (block.lines.length - 1) * block.lineHeight + descentOf(ctx, last);
  const paint = (top: number): void => {
    ctx.fillStyle = fill;
    drawBlock(ctx, block, GOTHIC, weight, top + ascent - block.size);
  };
  return {
    height,
    draw: (top) => (shadow ? drawWithShadow(ctx, () => paint(top)) : paint(top)),
  };
}

/** 本体に積む要素と、次の要素までの間隔 */
interface Stacked {
  readonly block: VBlock;
  readonly gapAfter: number;
}

/** 要素を指定の間隔で積み、[from, to] の間で上下中央に置く */
function drawCentered(items: readonly Stacked[], from: number, to: number): void {
  const visible = items.filter((item) => item.block.height > 0);
  const total = visible.reduce(
    (sum, item, i) => sum + item.block.height + (i < visible.length - 1 ? item.gapAfter : 0), 0,
  );
  let y = from + Math.max(0, (to - from - total) / 2);
  for (const item of visible) {
    item.block.draw(y);
    y += item.block.height + item.gapAfter;
  }
}

/** 本体の先頭に置く地域。アクセント色で、下の店名・フックの見出しとして読ませる */
function areaVBlock(ctx: CanvasRenderingContext2D, area: string, palette: Palette, maxPx = AREA_PX): VBlock {
  if (area === '') return EMPTY_BLOCK;
  const basePx = Math.min(AREA_PX, maxPx);
  const block = fitBlock(ctx, area, GOTHIC, 'bold', {
    basePx, minPx: Math.min(AREA_MIN_PX, basePx - 4), maxLines: 1, lineRatio: 1.2,
  });
  return textVBlock(ctx, block, 'bold', palette.accent);
}

/** 下端の要素を先頭行と上下対称の位置に描き、短い線の上端のy座標を返す */
function drawBottomAccent(
  ctx: CanvasRenderingContext2D, block: VBlock, header: HeaderMetrics, palette: Palette,
): number {
  const bottom = THUMB_H - header.textTop;
  if (block.height === 0) return bottom;
  const top = bottom - block.height;
  const ruleTop = top - header.ruleGap - ACCENT_RULE_H;
  ctx.fillStyle = withAlpha(palette.accent, 0.55);
  ctx.fillRect(MARGIN_X, ruleTop, ACCENT_RULE_W, ACCENT_RULE_H);
  block.draw(top);
  return ruleTop;
}

const HONORIFIC = 'さん';
// 名前公開型の下端に置く定型文。詳細は有料部分で読ませる
const NAMES_TEASER = 'どこまでできるかは本編で';

/** セラピスト名と敬称を分ける。敬称は名前より小さく描くため、入力に含まれていても切り離す */
export function splitHonorific(raw: string): { readonly name: string; readonly honorific: string } {
  const trimmed = raw.trim();
  const name = trimmed.endsWith(HONORIFIC) ? trimmed.slice(0, -HONORIFIC.length).trim() : trimmed;
  return { name, honorific: name === '' ? '' : HONORIFIC };
}

/** セラピスト名(大)と敬称(小)を同じベースラインに並べる要素 */
function therapistVBlock(ctx: CanvasRenderingContext2D, raw: string, palette: Palette): VBlock {
  const { name, honorific } = splitHonorific(raw);
  if (name === '') return EMPTY_BLOCK;
  const suffixRatio = 0.5;
  const gap = 10;
  const nameFont = (size: number): string => `900 ${size}px ${GOTHIC}`;
  const suffixFont = (size: number): string => `bold ${Math.round(size * suffixRatio)}px ${GOTHIC}`;
  const widthAt = (size: number): number => {
    ctx.font = nameFont(size);
    const nameW = ctx.measureText(name).width;
    ctx.font = suffixFont(size);
    return nameW + gap + ctx.measureText(honorific).width;
  };
  let size = 176;
  while (size > 80 && widthAt(size) > TEXT_W) size -= 4;
  ctx.font = nameFont(size);
  const ascent = ascentOf(ctx, name);
  return {
    height: ascent + descentOf(ctx, name),
    draw: (top) => drawWithShadow(ctx, () => {
      const baseline = top + ascent;
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = palette.text;
      ctx.font = nameFont(size);
      ctx.fillText(name, MARGIN_X, baseline, TEXT_W);
      const nameW = ctx.measureText(name).width;
      ctx.font = suffixFont(size);
      ctx.fillStyle = withAlpha(palette.text, 0.85);
      ctx.fillText(honorific, MARGIN_X + nameW + gap, baseline);
    }),
  };
}

/** 名前公開型: 地域 → 店名 → セラピスト名(最大) → 定型文の順に上から読ませる。詳細レビューは有料部分で読ませる */
function drawNamesBody(
  ctx: CanvasRenderingContext2D, input: ThumbnailInput, palette: Palette, header: HeaderMetrics,
): void {
  // 定型文は地域・店名・セラピスト名より優先度が低いため、小さく控えめな色にする
  const teaser = fitBlock(ctx, NAMES_TEASER, GOTHIC, 'bold', {
    basePx: TEASER_PX, minPx: 36, maxLines: 1, lineRatio: 1.28,
  });
  const bottomRule = drawBottomAccent(
    ctx, textVBlock(ctx, teaser, 'bold', withAlpha(palette.text, 0.72)), header, palette,
  );

  const shop = input.shopName === '' ? undefined : fitBlock(ctx, input.shopName, GOTHIC, '900', {
    basePx: 100, minPx: 56, maxLines: 1, lineRatio: 1.2,
  });
  drawCentered([
    {
      block: areaVBlock(
        ctx, input.area, palette,
        shop === undefined ? AREA_PX : Math.max(AREA_FLOOR_PX, Math.round(shop.size * AREA_TO_SHOP)),
      ),
      gapAfter: AREA_GAP,
    },
    {
      block: shop === undefined ? EMPTY_BLOCK : textVBlock(ctx, shop, '900', withAlpha(palette.text, 0.92)),
      gapAfter: BODY_GAP,
    },
    { block: therapistVBlock(ctx, input.therapistName, palette), gapAfter: 0 },
  ], header.ruleBottom, bottomRule);
}

/** 概要型: 地域 → フック(最大)。店名とセラピスト名は有料部分で明かす */
function drawSummaryBody(
  ctx: CanvasRenderingContext2D, input: ThumbnailInput, palette: Palette, header: HeaderMetrics,
): void {
  const bottom = THUMB_H - header.textTop;
  const area = areaVBlock(ctx, input.area, palette);
  if (input.hook === '') {
    drawCentered([{ block: area, gapAfter: 0 }], header.ruleBottom, bottom);
    return;
  }
  // 地域の分を除き、上下に BODY_GAP 以上の余白を残せる高さに収める
  const areaSpace = area.height === 0 ? 0 : area.height + AREA_GAP;
  const hook = fitBlock(ctx, manualLineBreaks(input.hook), GOTHIC, '900', {
    basePx: 150, minPx: 64, maxLines: 3, lineRatio: 1.3,
    maxHeight: bottom - header.ruleBottom - BODY_GAP * 2 - areaSpace,
  });
  drawCentered([
    { block: area, gapAfter: AREA_GAP },
    { block: textVBlock(ctx, hook, '900', palette.text, true), gapAfter: 0 },
  ], header.ruleBottom, bottom);
}

/** 先頭行: 明朝のシリーズ名。下に二重線を引く */
function drawHeader(ctx: CanvasRenderingContext2D, palette: Palette): HeaderMetrics {
  const baseline = TOP_MARGIN + 60;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = palette.accent;
  ctx.font = `700 60px ${MINCHO}`;
  ctx.letterSpacing = '6px';
  ctx.fillText(SERIES_NAME, MARGIN_X, baseline);
  const textTop = baseline - ascentOf(ctx, SERIES_NAME);
  const textBottom = baseline + descentOf(ctx, SERIES_NAME);
  ctx.restore();

  const ruleY = baseline + 34;
  ctx.fillStyle = withAlpha(palette.accent, 0.9);
  ctx.fillRect(MARGIN_X, ruleY, TEXT_W, 3);
  ctx.fillStyle = withAlpha(palette.accent, 0.45);
  ctx.fillRect(MARGIN_X, ruleY + 10, TEXT_W, 1.5);
  return { textTop, ruleGap: ruleY - textBottom, ruleBottom: ruleY + 11.5 };
}

// 透かしの写真。縮めてから引き伸ばしてぼかし、明るさを配色の色に置き換えて浮かせる
const WATERMARK_W = 300;
const WATERMARK_H = Math.round(WATERMARK_W * THUMB_H / THUMB_W);
const WATERMARK_ALPHA = 0.4;
// 明るさを何乗するか。1より大きいと暗い所が消えて光だけが残り、1より小さいと暗い所(ベッドや床)も持ち上がる
const WATERMARK_GAMMA = 0.8;
// 文字を置く左端の強さ。右端を1として左から右へ強める
const WATERMARK_LEFT = 0.3;
// 写真の光の色。アクセント色を白へ寄せる割合
const WATERMARK_TINT_TO_WHITE = 0.45;

export interface CropRect {
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
}

/** 縦横比を保って描き先を覆う、写真の中央の切り出し範囲 */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number): CropRect {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const sw = dstW / scale;
  const sh = dstH / scale;
  return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh };
}

/**
 * 写真の画素を、明るさだけを残した単色に置き換える。
 * 明るさを WATERMARK_GAMMA 乗し、左端ほど弱める。不透明のまま返す
 */
export function toneWatermark(
  pixels: Uint8ClampedArray, width: number, tint: readonly [number, number, number],
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const x = (i / 4) % width;
    const fade = WATERMARK_LEFT + (1 - WATERMARK_LEFT) * (width === 1 ? 1 : x / (width - 1));
    const luma = (0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!) / 255;
    const v = luma ** WATERMARK_GAMMA * fade;
    out[i] = tint[0] * v;
    out[i + 1] = tint[1] * v;
    out[i + 2] = tint[2] * v;
    out[i + 3] = 255;
  }
  return out;
}

/** 写真を縮めて単色にした画像。黒い所は加算しても変わらないので、そのまま重ねられる */
function watermarkLayer(image: WatermarkImage, palette: Palette): HTMLCanvasElement {
  const layer = document.createElement('canvas');
  layer.width = WATERMARK_W;
  layer.height = WATERMARK_H;
  const lctx = layer.getContext('2d', { willReadFrequently: true });
  if (lctx === null) throw new Error('透かしの写真を描くCanvasを用意できませんでした');
  const { sx, sy, sw, sh } = coverCrop(image.width, image.height, WATERMARK_W, WATERMARK_H);
  lctx.imageSmoothingQuality = 'high';
  lctx.drawImage(image, sx, sy, sw, sh, 0, 0, WATERMARK_W, WATERMARK_H);
  const data = lctx.getImageData(0, 0, WATERMARK_W, WATERMARK_H);
  const accent = parseHex(palette.accent);
  const tint = accent.map((c) => c + (255 - c) * WATERMARK_TINT_TO_WHITE) as [number, number, number];
  lctx.putImageData(new ImageData(toneWatermark(data.data, WATERMARK_W, tint), WATERMARK_W, WATERMARK_H), 0, 0);
  return layer;
}

function drawWatermark(ctx: CanvasRenderingContext2D, image: WatermarkImage, palette: Palette): void {
  const layer = watermarkLayer(image, palette);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = WATERMARK_ALPHA;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(layer, 0, 0, THUMB_W, THUMB_H);
  ctx.restore();
}

// 縦グラデーションの上端の明るさ(色味を変えずに明るくする倍率)と、上からのスポット光の強さ
const GRADIENT_TOP_BRIGHTEN = 1.5;
const SPOT_ALPHA = 0.3;

/** 縦グラデーション + 透かしの写真 + 上からのスポット光 + 周辺減光 + 粒子 */
function drawBackground(ctx: CanvasRenderingContext2D, palette: Palette, watermark: WatermarkImage | null): void {
  const base = ctx.createLinearGradient(0, 0, 0, THUMB_H);
  base.addColorStop(0, brighten(palette.bgTo, GRADIENT_TOP_BRIGHTEN));
  base.addColorStop(0.55, palette.bgTo);
  base.addColorStop(1, palette.bgFrom);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  if (watermark !== null) drawWatermark(ctx, watermark, palette);

  const spotX = THUMB_W * 0.8;
  const spot = ctx.createRadialGradient(spotX, -80, 0, spotX, -80, THUMB_W * 0.9);
  spot.addColorStop(0, withAlpha(palette.accent, SPOT_ALPHA));
  spot.addColorStop(1, withAlpha(palette.accent, 0));
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  const cx = THUMB_W / 2;
  const cy = THUMB_H / 2;
  const vignette = ctx.createRadialGradient(cx, cy, THUMB_H * 0.45, cx, cy, THUMB_W * 0.75);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  const pattern = grainPattern(ctx);
  if (pattern === null) return;
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  ctx.restore();
}

/** 二重の細線と四隅の菱形。線だけ金属調にし、文字には使わない */
function drawFrame(ctx: CanvasRenderingContext2D, palette: Palette): void {
  const metal = ctx.createLinearGradient(0, 0, THUMB_W, THUMB_H);
  metal.addColorStop(0, mixHex(palette.accent, '#ffffff', 0.5));
  metal.addColorStop(0.35, palette.accent);
  metal.addColorStop(0.5, mixHex(palette.accent, '#000000', 0.3));
  metal.addColorStop(0.7, mixHex(palette.accent, '#ffffff', 0.25));
  metal.addColorStop(1, palette.accent);

  ctx.save();
  ctx.strokeStyle = metal;
  ctx.lineWidth = 3;
  ctx.strokeRect(FRAME_OUTER, FRAME_OUTER, THUMB_W - FRAME_OUTER * 2, THUMB_H - FRAME_OUTER * 2);
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(FRAME_INNER, FRAME_INNER, THUMB_W - FRAME_INNER * 2, THUMB_H - FRAME_INNER * 2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = metal;
  const corners: readonly (readonly [number, number])[] = [
    [FRAME_OUTER, FRAME_OUTER], [THUMB_W - FRAME_OUTER, FRAME_OUTER],
    [FRAME_OUTER, THUMB_H - FRAME_OUTER], [THUMB_W - FRAME_OUTER, THUMB_H - FRAME_OUTER],
  ];
  for (const [x, y] of corners) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-9, -9, 18, 18);
    ctx.restore();
  }
  ctx.restore();
}

/** シード固定の粒子。毎回同じ画像になるよう乱数を固定する */
function grainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = GRAIN_TILE;
  tile.height = GRAIN_TILE;
  const tctx = tile.getContext('2d');
  if (tctx === null) return null;
  const img = tctx.createImageData(GRAIN_TILE, GRAIN_TILE);
  const rnd = mulberry32(GRAIN_SEED);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(rnd() * 256);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  return ctx.createPattern(tile, 'repeat');
}

function mulberry32(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHex(hex: string): readonly [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (m === null) throw new Error(`配色の色指定が #rrggbb 形式ではありません: ${hex}`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 色味を保ったまま各チャンネルを factor 倍に明るくする */
export function brighten(hex: string, factor: number): string {
  const [r, g, b] = parseHex(hex).map((c) => Math.min(255, Math.round(c * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

export function mixHex(from: string, to: string, t: number): string {
  const a = parseHex(from);
  const b = parseHex(to);
  const ch = (i: 0 | 1 | 2): number => Math.round(a[i] + (b[i] - a[i]) * t);
  return `rgb(${ch(0)}, ${ch(1)}, ${ch(2)})`;
}

export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) reject(new Error('サムネをPNGにできませんでした'));
      else resolve(blob);
    }, 'image/png');
  });
}

export function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): void {
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = filename;
  a.click();
}
