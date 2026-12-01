// Claude Code に書き出させる原稿ファイルの置き方。記事ボードは同じ規則で読み戻す。
// 原稿はPJ内の data/articles(git の管理外)に置く(AGENTS.md)。
// 記事プロンプトでは素の文章を書かせ、本人がボードで直したあと、別の依頼で投稿用HTMLへマークアップさせる(U-23)。

import { needsLookup } from '../identity-lookup';
import type { VisitRecord } from '../types';
import type { NameDisclosure } from './style-profile';

/** 回答ごとのフォルダ名は「通し番号4桁-回答ID」。ボードは末尾の回答IDで照合する */
export function articleFolderName(record: Pick<VisitRecord, 'id' | 'seriesNo'>): string {
  return `${String(record.seriesNo).padStart(4, '0')}-${record.id}`;
}

/** フォルダ名から回答IDを取り出す。規則に合わない名前は null */
export function recordIdOfFolder(name: string): string | null {
  const match = /^\d{4,}-(.+)$/.exec(name);
  return match?.[1] ?? null;
}

/** プロンプトの2種類(通常/名前公開版)を別フォルダに分ける */
export const VARIANT_DIRS: Readonly<Record<NameDisclosure, string>> = { paid: 'standard', free: 'names' };

/**
 * 1つの版を作るファイル。先頭の4つは記事プロンプトで書かせる素の文章で、ボードで直せる。
 * 残りの2つはマークアップの依頼で書かせる投稿用HTML。
 * id は名前の出し方(NameDisclosure の paid/free)と取り違えないよう Text/Html を付ける。保存されない
 */
export const ARTICLE_PARTS = [
  { id: 'title', file: 'title.txt', label: 'タイトル', short: 'タイトル' },
  { id: 'tags', file: 'tags.txt', label: 'タグ', short: 'タグ' },
  { id: 'freeText', file: 'free-part.txt', label: '無料部分', short: '無料' },
  { id: 'paidText', file: 'paid-part.txt', label: '有料部分', short: '有料' },
  { id: 'freeHtml', file: 'free-part.html', label: '無料部分のHTML', short: '無料' },
  { id: 'paidHtml', file: 'paid-part.html', label: '有料部分のHTML', short: '有料' },
] as const;
export type ArticlePart = (typeof ARTICLE_PARTS)[number]['id'];

/** 記事プロンプトで書かせ、ボードで直せる素の文章 */
export const SOURCE_PARTS = ['title', 'tags', 'freeText', 'paidText'] as const satisfies readonly ArticlePart[];
export type SourcePart = (typeof SOURCE_PARTS)[number];

/** 素の文章と、それをマークアップしたHTML */
export const MARKUP_PAIRS = [
  { text: 'freeText', html: 'freeHtml' },
  { text: 'paidText', html: 'paidHtml' },
] as const satisfies readonly { readonly text: ArticlePart; readonly html: ArticlePart }[];

/** 投稿画面へ貼る順。本文はHTMLを貼る */
export const POST_PARTS = ['title', 'tags', 'freeHtml', 'paidHtml'] as const satisfies readonly ArticlePart[];

export const isSourcePart = (part: string): part is SourcePart => (SOURCE_PARTS as readonly string[]).includes(part);

export function partSpec(id: ArticlePart): (typeof ARTICLE_PARTS)[number] {
  const spec = ARTICLE_PARTS.find((part) => part.id === id);
  if (spec === undefined) throw new Error(`原稿の部分が不明です: ${id}`);
  return spec;
}

export function joinPath(base: string, ...parts: readonly string[]): string {
  const sep = base.includes('\\') ? '\\' : '/';
  return [base.replace(/[\\/]+$/, ''), ...parts].join(sep);
}

/** 版のフォルダの絶対パス */
export function variantDir(baseDir: string, folderName: string, disclosure: NameDisclosure): string {
  return joinPath(baseDir, folderName, VARIANT_DIRS[disclosure]);
}

/**
 * 記事プロンプトで店舗情報を確かめさせたときの結果。回答フォルダの直下に置き、ボードが読んで記録の空欄を埋める。
 * 中身は「店舗情報を取得」に貼る返答と同じ形のJSON
 */
export const LOOKUP_FILE = 'identity.json';

/** 店舗情報の確認結果の保存先 */
export function lookupFilePath(baseDir: string, record: Pick<VisitRecord, 'id' | 'seriesNo'>): string {
  return joinPath(baseDir, articleFolderName(record), LOOKUP_FILE);
}

/** 単体・再訪の記事プロンプトの末尾に付ける、保存先の指示 */
export function articleSaveSection(baseDir: string, record: VisitRecord, disclosure: NameDisclosure): string {
  return `## 保存(Claude Code)
${ARTICLE_SAVE_RULE}
${articleSaveFileLines(baseDir, record, disclosure)}`;
}

/** 原稿の保存の規則。この文はskillに置き、保存先のパスは記事ごとの依頼に入れる */
export const ARTICLE_SAVE_RULE = '出力形式の1〜4(店舗情報の確認があるときは5も)を、コードブロックの中身だけ(```は含めない)で次のファイルにUTF-8で保存する。フォルダがなければ作り、既存のファイルは上書きする。チャットへの出力も省かない。';

/**
 * 素の文章4ファイルの保存先。1ファイルを1行にする。
 * 店舗情報の確認があるときは、5つ目のJSONの保存先も足す。記事ボードがそれを読んで記録の空欄を埋める
 */
export function articleSaveFileLines(baseDir: string, record: VisitRecord, disclosure: NameDisclosure): string {
  const dir = variantDir(baseDir, articleFolderName(record), disclosure);
  const lines = SOURCE_PARTS.map((id) => partSpec(id)).map((part) => `- ${part.label}: ${joinPath(dir, part.file)}`);
  const lookup = needsLookup(record)
    ? [`- 店舗情報JSON(5つ目のブロックの中身。記事ボードがこのファイルを読んで記録に反映する): ${lookupFilePath(baseDir, record)}`]
    : [];
  return [...lines, ...lookup].join('\n');
}
