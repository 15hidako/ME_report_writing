import type { IdentityField, VisitRecord } from './types';
import { isHttpUrl } from './url';

export const IDENTITY_FIELDS = ['shopName', 'shopUrl', 'therapistName', 'therapistXUrl'] as const satisfies readonly IdentityField[];
const SHOP_FIELDS = ['shopName', 'shopUrl'] as const satisfies readonly IdentityField[];

export type IdentityValues = Readonly<Record<IdentityField, string>>;

export interface IdentitySuggestion {
  readonly values: Partial<IdentityValues>;
  /** 同じプロフィールURLを持つ過去記録の通し番号 */
  readonly sameTherapistSeriesNo: number | null;
}

function parseHttpUrl(url: string): URL | null {
  return isHttpUrl(url) ? new URL(url) : null;
}

/** 同じサイトかを比べるキー。www の有無は区別しない */
export function siteKey(url: string): string | null {
  const parsed = parseHttpUrl(url);
  return parsed === null ? null : parsed.hostname.replace(/^www\./, '');
}

/** 同じページかを比べるキー。クエリでセラピストを分けるサイトがあるため、クエリは残す */
export function pageKey(url: string): string | null {
  const parsed = parseHttpUrl(url);
  return parsed === null ? null : `${siteKey(url)}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
}

export function shopUrlFromProfile(profileUrl: string): string | null {
  const parsed = parseHttpUrl(profileUrl);
  return parsed === null ? null : `${parsed.origin}/`;
}

export function blankFields(values: IdentityValues): IdentityField[] {
  return IDENTITY_FIELDS.filter((field) => values[field].trim() === '');
}

function filledValues(record: VisitRecord | undefined, fields: readonly IdentityField[]): Partial<IdentityValues> {
  if (record === undefined) return {};
  return Object.fromEntries(fields.flatMap((field) => {
    const value = record.basic[field].trim();
    return value === '' ? [] : [[field, value]];
  }));
}

/** プロフィールURLを手がかりに、過去記録から店とセラピストの情報を探す */
export function suggestIdentity(
  records: readonly VisitRecord[], profileUrl: string, excludeId?: string,
): IdentitySuggestion {
  const page = pageKey(profileUrl);
  const site = siteKey(profileUrl);
  if (page === null || site === null) return { values: {}, sameTherapistSeriesNo: null };
  const latestFirst = records.filter((record) => record.id !== excludeId).sort((a, b) => b.seriesNo - a.seriesNo);
  const sameTherapist = latestFirst.find((record) => pageKey(record.basic.therapistProfileUrl) === page);
  // 店名は表記ゆれを防ぐため、同じ店で最初に使った表記を出す
  const sameShop = [...latestFirst].reverse().find((record) =>
    record.basic.shopName.trim() !== '' && siteKey(record.basic.therapistProfileUrl) === site);
  return {
    values: { ...filledValues(sameShop, SHOP_FIELDS), ...filledValues(sameTherapist, IDENTITY_FIELDS) },
    sameTherapistSeriesNo: sameTherapist?.seriesNo ?? null,
  };
}

/** 記録の店のサイト。プロフィールURLがなければ店URLで見る */
function shopSite(record: VisitRecord): string | null {
  return siteKey(record.basic.therapistProfileUrl) ?? siteKey(record.basic.shopUrl);
}

/** 同じサイトの記録で、通し番号がいちばん若いものの店名。なければ null */
function canonicalShopName(records: readonly VisitRecord[], site: string): string | null {
  const first = [...records]
    .filter((record) => record.basic.shopName.trim() !== '' && shopSite(record) === site)
    .sort((a, b) => a.seriesNo - b.seriesNo)[0];
  return first?.basic.shopName.trim() ?? null;
}

/**
 * 店名を、同じ店(同じサイト)で最初に使った表記にそろえる。
 * 手入力やスマホの回答で「ANEHIME」と「アネヒメ」のように分かれると、記事やカードの表記がずれるため
 */
export function alignShopName(record: VisitRecord, records: readonly VisitRecord[]): VisitRecord {
  const site = shopSite(record);
  // 空欄は店舗情報の確認と補完で埋めるので、ここでは表記の違う店名だけを直す
  if (site === null || record.basic.shopName.trim() === '') return record;
  const name = canonicalShopName([...records.filter((item) => item.id !== record.id), record], site);
  if (name === null || name === record.basic.shopName) return record;
  return { ...record, basic: { ...record.basic, shopName: name } };
}

/**
 * 保存済みの記録のうち、店名をそろえたものだけを返す。
 * 表記を直しただけなので updatedAt は変えない。変えると、あとから届いたスマホの回答が古い扱いになり競合と誤判定される
 */
export function alignShopNames(records: readonly VisitRecord[]): VisitRecord[] {
  return records.flatMap((record) => {
    const aligned = alignShopName(record, records);
    return aligned === record ? [] : [aligned];
  });
}
