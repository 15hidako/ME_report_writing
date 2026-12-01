// 原稿を読む・直す画面。素の文章(title/tags/free-part.txt/paid-part.txt)だけを扱い、
// 投稿用HTMLは Claude がマークアップで書く(U-23)。文章は本人が決めるので、この画面は言葉を変えない。

import { SOURCE_PARTS, partSpec, type ArticlePart, type SourcePart } from '../prompt/article-files';
import { esc, toast } from '../ui/widgets';
import { errText } from '../guards';
import type { MarkupState } from './articles';
import type { PartText } from './local-api';
import { applyMarker, type MarkerAction } from './marker-edit';

/**
 * 素の文章の記法(### 見出し、- 項目、空行で段落、段落内の改行)を読むための表示にする。
 * 文字はすべてエスケープし、リンクも作らない。投稿用のHTMLとは別物
 */
export function plainToReadingHtml(text: string): string {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/);
  return blocks.map((block) => {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    const out: string[] = [];
    let paragraph: string[] = [];
    let list: string[] = [];
    const flushParagraph = (): void => {
      if (paragraph.length > 0) out.push(`<p>${paragraph.map(esc).join('<br />')}</p>`);
      paragraph = [];
    };
    const flushList = (): void => {
      if (list.length > 0) out.push(`<ul>${list.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`);
      list = [];
    };
    for (const line of lines) {
      const heading = /^###\s+(.*)$/.exec(line);
      const item = /^-\s+(.*)$/.exec(line);
      if (heading !== null) {
        flushParagraph();
        flushList();
        out.push(`<h3>${esc(heading[1]!)}</h3>`);
      } else if (item !== null) {
        flushParagraph();
        list.push(item[1]!);
      } else {
        flushList();
        paragraph.push(line);
      }
    }
    flushParagraph();
    flushList();
    return out.join('');
  }).join('');
}

/** read: 素の文章を読む、edit: 直す、html: マークアップ後のHTMLを投稿したときの見た目で読む */
export type EditorMode = 'read' | 'edit' | 'html';
export const HTML_PARTS = ['freeHtml', 'paidHtml'] as const;
export type HtmlPart = (typeof HTML_PARTS)[number];
export type HtmlTexts = Readonly<Record<HtmlPart, string>>;

const PREVIEW_STYLE = `
  html { color-scheme: light; }
  body { margin: 0; padding: 28px clamp(16px, 5vw, 36px); color: #222; background: #fff; font-family: 'Hiragino Sans', 'Yu Gothic UI', sans-serif; font-size: 16px; line-height: 1.9; }
  img { max-width: 100%; height: auto; }
  .paywall { display: flex; align-items: center; gap: 14px; margin: 44px 0; color: #888; font-size: 12px; font-weight: 600; }
  .paywall::before, .paywall::after { content: ''; flex: 1; border-top: 1px solid #ccc; }
  ::selection { background: #b6d4fe; }`;

/**
 * 投稿用HTMLを、ボードの見た目から切り離して読むための文書。
 * iframe は sandbox でスクリプトを止めるので、HTMLの中身はそのまま入れる。
 * 部分ごとの囲みは、選んだ範囲がどのファイルのどこかを当てるのに使う(marker-edit.ts)
 */
export function previewDocument(html: HtmlTexts): string {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8" /><style>${PREVIEW_STYLE}</style></head><body>`
    + `<div data-part="freeHtml">${html.freeHtml}</div><div class="paywall">ここから有料</div><div data-part="paidHtml">${html.paidHtml}</div>`
    + '</body></html>';
}

export type SourceTexts = Readonly<Record<SourcePart, string>>;

const MARKUP_LABELS: Readonly<Record<MarkupState, string>> = {
  ready: 'マークアップ済み',
  stale: '直した文章はまだHTMLに入っていません',
  none: 'マークアップ前',
};

function readHtml(texts: SourceTexts): string {
  const tags = texts.tags.split(/[,、]/).map((tag) => tag.trim()).filter((tag) => tag !== '');
  return `
    <h2 class="article-title">${esc(texts.title.trim())}</h2>
    ${tags.length === 0 ? '' : `<ul class="article-tags">${tags.map((tag) => `<li>${esc(tag)}</li>`).join('')}</ul>`}
    <section class="article-part" aria-label="${partSpec('freeText').label}">${plainToReadingHtml(texts.freeText)}</section>
    <div class="article-paywall" role="separator">ここから有料</div>
    <section class="article-part" aria-label="${partSpec('paidText').label}">${plainToReadingHtml(texts.paidText)}</section>`;
}

/**
 * 入力欄に入れたときに見える文字。改行は LF にそろい、1行の入力欄(タグ)は改行が消える。
 * 開いただけで「変更あり」にならないよう、変更の有無はこの形どうしで比べる
 */
export function asShown(part: SourcePart, text: string): string {
  const lf = text.replace(/\r\n?/g, '\n');
  return part === 'tags' ? lf.replace(/\n/g, '') : lf;
}

/**
 * 入力欄は空で組み、中身は fillFields で入れる。textarea の中に書くと先頭の改行が読み飛ばされるため
 */
function editHtml(): string {
  const field = (part: SourcePart, control: string): string => `
    <label class="article-field" data-part="${part}"><span>${partSpec(part).label}</span>${control}</label>`;
  return `
    ${field('title', '<textarea name="title" rows="2" spellcheck="false"></textarea>')}
    ${field('tags', '<input name="tags" spellcheck="false" />')}
    ${field('freeText', '<textarea name="freeText" spellcheck="false"></textarea>')}
    <div class="article-paywall" role="separator">ここから有料</div>
    ${field('paidText', '<textarea name="paidText" spellcheck="false"></textarea>')}`;
}

function fillFields(root: ParentNode, texts: SourceTexts): void {
  for (const part of SOURCE_PARTS) {
    const field = root.querySelector<HTMLTextAreaElement | HTMLInputElement>(`[name="${part}"]`);
    if (field !== null) field.value = texts[part];
  }
}

export interface EditorView {
  readonly heading: string;
  readonly mode: EditorMode;
  readonly texts: SourceTexts;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly markup: MarkupState;
  /** マークアップ後のHTMLがあるか。ないときは「仕上がり」を出さない */
  readonly hasHtml: boolean;
  /** 仕上がりで見せるHTML */
  readonly html: HtmlTexts;
  /** 仕上がりの枠の高さ。描き直したときにスクロール位置を保つため、前の高さで組む */
  readonly previewHeight: number | null;
}

const MARKER_BUTTONS: readonly { readonly action: MarkerAction; readonly label: string; readonly name: string }[] = [
  { action: 'yellow', label: '黄', name: '黄のマーカーを引く' },
  { action: 'orange', label: 'オレンジ', name: 'オレンジのマーカーを引く' },
  { action: 'remove', label: '外す', name: 'マーカーを外す' },
];

/** マーカーを付け外しできるか。直した文章がHTMLに入っていないときに書くと、HTMLが新しくなって「マークアップ済み」に見えてしまう */
export const canMark = (markup: MarkupState, dirty: boolean): boolean => markup === 'ready' && !dirty;

/** 仕上がりで選んだ文字にマーカーを付け外しする道具 */
function markerToolsHtml(view: EditorView): string {
  if (view.mode !== 'html' || !canMark(view.markup, view.dirty)) return '';
  const buttons = MARKER_BUTTONS.map(({ action, label, name }) => `
    <button type="button" data-marker="${action}" aria-label="${name}"${view.saving ? ' disabled' : ''}>${label}</button>`).join('');
  return `<div class="marker-tools" role="toolbar" aria-label="マーカー">${buttons}</div>`;
}

function bodyHtml(view: EditorView): string {
  if (view.mode === 'read') return readHtml(view.texts);
  if (view.mode === 'edit') return editHtml();
  // 題名は投稿画面でも本文の外にあるので、枠の外に出す
  return `
    <h2 class="article-title">${esc(view.texts.title.trim())}</h2>
    <iframe class="article-preview" sandbox="allow-same-origin" title="マークアップ後の本文"${
      view.previewHeight === null ? '' : ` style="height: ${view.previewHeight}px"`} srcdoc="${esc(previewDocument(view.html))}"></iframe>`;
}

export function articleEditorHtml(view: EditorView): string {
  const tab = (mode: EditorMode, label: string): string =>
    `<button type="button" data-mode="${mode}" aria-pressed="${view.mode === mode}">${label}</button>`;
  return `
    <form method="dialog" class="article-form" data-mode="${view.mode}">
      <header class="article-head">
        <h2 class="article-heading">${esc(view.heading)}</h2>
        <div class="segmented" role="group" aria-label="表示">${tab('read', '読む')}${tab('edit', '直す')}${
          view.hasHtml ? tab('html', '仕上がり') : ''}</div>
        <button type="button" class="article-close" data-act="close" aria-label="閉じる">×</button>
      </header>
      <div class="article-body">${bodyHtml(view)}</div>
      <footer class="article-foot">
        ${markerToolsHtml(view)}
        <span class="article-status" data-markup="${view.markup}">${view.dirty ? '保存していない変更があります' : MARKUP_LABELS[view.markup]}</span>
        <button type="button" data-act="save"${view.dirty && !view.saving ? '' : ' disabled'}>${view.saving ? '保存中…' : '保存'}</button>
        <button type="button" class="primary" data-act="markup"${view.saving ? ' disabled' : ''}>${
          view.markup === 'ready' && !view.dirty ? 'マークアップし直す' : 'マークアップを依頼'}</button>
      </footer>
    </form>`;
}

export interface EditorDeps {
  readonly heading: string;
  /** ある部分か。ボードが data/ を読み直すたびに変わる。ない部分は読まない */
  readonly exists: (part: ArticlePart) => boolean;
  readonly fetchPart: (part: ArticlePart) => Promise<PartText>;
  /** 書いたあとの更新時刻を返す。HTMLはマーカーの付け外しだけを書く */
  readonly savePart: (part: SourcePart | HtmlPart, text: string, baseModifiedAt: number) => Promise<number>;
  /** いまのHTMLの状態。ボードが data/ を読み直すたびに変わる */
  readonly markup: () => MarkupState;
  /** 保存した文章のマークアップを Claude に頼む(プロンプトをコピーして Claude を開く) */
  readonly requestMarkup: () => Promise<void>;
  /** 保存したあと、ボードに data/ を読み直させる */
  readonly onSaved: () => void;
}

const EMPTY: SourceTexts = { title: '', tags: '', freeText: '', paidText: '' };

/**
 * 原稿を読み込んで画面を開く。開いたあとの操作はすべてこの中で扱う。
 * 戻り値の refresh は、ボードが data/ を読み直したときにHTMLの状態の表示を合わせる
 */
export async function openArticleEditor(dialog: HTMLDialogElement, deps: EditorDeps): Promise<{ refresh: () => void }> {
  const loaded = await Promise.all(SOURCE_PARTS.map(async (part): Promise<[SourcePart, PartText]> =>
    [part, deps.exists(part) ? await deps.fetchPart(part) : { text: '', modifiedAt: 0 }]));
  let saved: Record<SourcePart, PartText> = Object.fromEntries(loaded) as Record<SourcePart, PartText>;
  let texts: Record<SourcePart, string> = { ...EMPTY };
  for (const part of SOURCE_PARTS) texts[part] = asShown(part, saved[part].text);
  let mode: EditorMode = 'read';
  let saving = false;
  const NO_FILE: PartText = { text: '', modifiedAt: 0 };
  let htmlParts: Readonly<Record<HtmlPart, PartText>> = { freeHtml: NO_FILE, paidHtml: NO_FILE };
  const html = (): HtmlTexts => ({ freeHtml: htmlParts.freeHtml.text, paidHtml: htmlParts.paidHtml.text });
  let previewHeight: number | null = null;
  /** 表示の切り替えやHTMLの書き込みごとに進める。読み込みのあいだに切り替えたり閉じたりしたら、その結果は使わない */
  let generation = 0;
  const hasHtml = (): boolean => HTML_PARTS.some((part) => deps.exists(part));
  /** 仕上がりは開くたびに読み直す。マークアップし直したHTMLをそのまま見られるように */
  const loadHtml = async (): Promise<Record<HtmlPart, PartText>> => {
    const read = async (part: HtmlPart): Promise<PartText> => (deps.exists(part) ? deps.fetchPart(part) : NO_FILE);
    const [freeHtml, paidHtml] = await Promise.all([read('freeHtml'), read('paidHtml')]);
    return { freeHtml, paidHtml };
  };
  const sameHtml = (next: Readonly<Record<HtmlPart, PartText>>): boolean =>
    HTML_PARTS.every((part) => next[part].text === htmlParts[part].text && next[part].modifiedAt === htmlParts[part].modifiedAt);

  const changed = (part: SourcePart): boolean => texts[part] !== asShown(part, saved[part].text);
  const dirty = (): boolean => SOURCE_PARTS.some(changed);
  const render = (): void => {
    const focused = (document.activeElement as HTMLElement | null)?.getAttribute('name');
    const scroll = dialog.querySelector('.article-body')?.scrollTop ?? 0;
    dialog.innerHTML = articleEditorHtml({
      heading: deps.heading, mode, texts, dirty: dirty(), saving, markup: deps.markup(), hasHtml: hasHtml(), html: html(), previewHeight,
    });
    fillFields(dialog, texts);
    const preview = dialog.querySelector<HTMLIFrameElement>('.article-preview');
    // 中身の高さに合わせ、スクロールは外側の .article-body にまかせる
    preview?.addEventListener('load', () => {
      const height = preview.contentDocument?.documentElement.scrollHeight;
      if (height === undefined) return;
      previewHeight = height;
      preview.style.height = `${height}px`;
    }, { once: true });
    const body = dialog.querySelector('.article-body');
    if (body !== null) body.scrollTop = scroll;
    if (focused !== null && focused !== undefined) dialog.querySelector<HTMLElement>(`[name="${focused}"]`)?.focus({ preventScroll: true });
  };
  /** 入力のたびに全体を描き直すとカーソルが飛ぶので、足元の表示だけを合わせる */
  const renderFoot = (): void => {
    const status = dialog.querySelector<HTMLElement>('.article-status');
    const save = dialog.querySelector<HTMLButtonElement>('[data-act="save"]');
    const markup = dialog.querySelector<HTMLButtonElement>('[data-act="markup"]');
    const state = deps.markup();
    if (status !== null) {
      status.dataset['markup'] = state;
      status.textContent = dirty() ? '保存していない変更があります' : MARKUP_LABELS[state];
    }
    if (save !== null) {
      save.disabled = !dirty() || saving;
      save.textContent = saving ? '保存中…' : '保存';
    }
    if (markup !== null) {
      markup.disabled = saving;
      markup.textContent = state === 'ready' && !dirty() ? 'マークアップし直す' : 'マークアップを依頼';
    }
  };

  const save = async (): Promise<void> => {
    if (saving || !dirty()) return;
    saving = true;
    renderFoot();
    let wrote = false;
    try {
      const next = { ...saved };
      for (const part of SOURCE_PARTS) {
        if (!changed(part)) continue;
        const text = texts[part];
        const modifiedAt = await deps.savePart(part, text, saved[part].modifiedAt);
        next[part] = { text, modifiedAt };
        // 途中で失敗しても、書けた部分は保存済みとして扱う
        saved = { ...next };
        wrote = true;
      }
      toast('原稿を保存しました');
    } finally {
      saving = false;
      renderFoot();
      // 部分保存だけ成功したときも、古いHTMLのコピーを出したままにしない。
      if (wrote) deps.onSaved();
    }
  };

  /** 仕上がりで選んだ範囲にマーカーを付け外しし、HTMLのファイルに書く */
  const mark = async (action: MarkerAction): Promise<void> => {
    if (saving || mode !== 'html' || !canMark(deps.markup(), dirty())) return;
    const frame = dialog.querySelector<HTMLIFrameElement>('.article-preview');
    const selection = frame?.contentDocument?.getSelection() ?? null;
    if (selection === null || selection.rangeCount === 0) throw new Error('仕上がりの文章を選んでから押してください');
    const range = selection.getRangeAt(0);
    const start = range.startContainer;
    const container = (start.nodeType === Node.ELEMENT_NODE ? start as Element : start.parentElement)?.closest<HTMLElement>('[data-part]');
    const part = HTML_PARTS.find((item) => item === container?.dataset['part']);
    if (container === null || container === undefined || part === undefined) throw new Error('仕上がりの文章を選んでから押してください');
    const base = htmlParts[part];
    const text = applyMarker(container, base.text, range, action);
    generation += 1;
    saving = true;
    render();
    try {
      const modifiedAt = await deps.savePart(part, text, base.modifiedAt);
      htmlParts = { ...htmlParts, [part]: { text, modifiedAt } };
    } finally {
      saving = false;
      if (dialog.open) render();
    }
    deps.onSaved();
  };

  const close = (): void => {
    if (saving) return;
    if (dirty() && !confirm('保存していない変更を破棄しますか?')) return;
    dialog.close();
  };

  const run = (action: () => Promise<void>): void => {
    void action().catch((error: unknown) => toast(errText(error)));
  };

  const onClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement;
    const nextMode = target.closest<HTMLElement>('button[data-mode]')?.dataset['mode'];
    if (nextMode === 'read' || nextMode === 'edit') {
      generation += 1;
      if (nextMode !== mode) {
        mode = nextMode;
        render();
      }
      return;
    }
    if (nextMode === 'html') {
      if (mode === 'html') return;
      const current = ++generation;
      run(async () => {
        const next = await loadHtml();
        if (current !== generation || !dialog.open) return;
        htmlParts = next;
        previewHeight = null;
        mode = 'html';
        render();
      });
      return;
    }
    const marker = target.closest<HTMLElement>('button[data-marker]')?.dataset['marker'];
    if (marker === 'yellow' || marker === 'orange' || marker === 'remove') {
      run(() => mark(marker));
      return;
    }
    const act = target.closest<HTMLElement>('button[data-act]')?.dataset['act'];
    if (act === 'close') close();
    else if (act === 'save') run(save);
    else if (act === 'markup') {
      run(async () => {
        await save();
        // 保存できなかった変更があるまま頼むと、直す前の文章がマークアップされる
        if (dirty()) return;
        await deps.requestMarkup();
      });
    }
  };
  const onInput = (event: Event): void => {
    const field = event.target as HTMLInputElement | HTMLTextAreaElement;
    const part = SOURCE_PARTS.find((item) => item === field.name);
    if (part === undefined) return;
    texts = { ...texts, [part]: field.value };
    renderFoot();
  };
  const onKey = (event: KeyboardEvent): void => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      run(save);
    }
  };
  // Esc でも未保存の変更を確かめる
  const onCancel = (event: Event): void => {
    event.preventDefault();
    close();
  };
  const onSubmit = (event: Event): void => { event.preventDefault(); };
  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!saving && !dirty()) return;
    event.preventDefault();
    event.returnValue = '';
  };

  dialog.classList.add('article-dialog');
  dialog.addEventListener('click', onClick);
  dialog.addEventListener('input', onInput);
  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('cancel', onCancel);
  dialog.addEventListener('submit', onSubmit);
  window.addEventListener('beforeunload', onBeforeUnload);
  dialog.addEventListener('close', () => {
    dialog.removeEventListener('click', onClick);
    dialog.removeEventListener('input', onInput);
    dialog.removeEventListener('keydown', onKey);
    dialog.removeEventListener('cancel', onCancel);
    dialog.removeEventListener('submit', onSubmit);
    window.removeEventListener('beforeunload', onBeforeUnload);
    dialog.classList.remove('article-dialog');
    dialog.innerHTML = '';
  }, { once: true });
  render();
  dialog.showModal();
  let shownHtml = hasHtml();
  return {
    refresh: () => {
      if (!dialog.open) return;
      // マークアップが届いたら「仕上がり」を出し、仕上がりを見ているときは新しいHTMLに替える
      if (mode === 'html') {
        const current = ++generation;
        run(async () => {
          // ボードに戻るたびに呼ばれるので、HTMLか道具の出し方が変わったときだけ描き直す
          const next = await loadHtml();
          if (current !== generation || !dialog.open || mode !== 'html') return;
          const changedHtml = !sameHtml(next);
          htmlParts = next;
          if (!hasHtml()) mode = 'read';
          shownHtml = hasHtml();
          const toolsShown = dialog.querySelector('.marker-tools') !== null;
          if (changedHtml || mode !== 'html' || toolsShown !== canMark(deps.markup(), dirty())) render();
          else renderFoot();
        });
      } else if (hasHtml() !== shownHtml) {
        shownHtml = hasHtml();
        render();
      } else {
        renderFoot();
      }
    },
  };
}
