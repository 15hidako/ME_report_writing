import type { OptionVariant, VisitOption } from './types';

export const OPTION_TYPE_LABELS: Readonly<Record<string, string>> = {
  costume: '衣装変更',
  powder: 'パウダー',
  wash: '洗体',
  extension: '時間延長',
  treatment: '施術追加',
  other: 'その他',
};

export const MAX_OPTIONS = 10;
export const MAX_OPTION_VARIANTS = 10;

export function optionTypeLabel(type: string): string {
  return Object.hasOwn(OPTION_TYPE_LABELS, type) ? OPTION_TYPE_LABELS[type]! : type || '種類未確認';
}

/** 数字だけなら円表記にし、範囲や補足を含む書き方はそのまま出す */
function variantPrice(price: string): string {
  if (price === '') return '料金未確認';
  return /^\d+$/.test(price) ? `${Number(price).toLocaleString('ja-JP')}円` : price;
}

function variantDescription(variant: OptionVariant, index: number): string {
  return `${variant.detail === '' ? `種類${index + 1}` : variant.detail} ${variantPrice(variant.price)}`;
}

export function optionDescription(option: VisitOption): string {
  const type = optionTypeLabel(option.type);
  if (option.variants !== undefined) {
    return `${type}（${option.variants.length}種類）: ${option.variants.map(variantDescription).join('／')}`;
  }
  const detail = option.detail === '' ? '' : `（${option.detail}）`;
  const price = option.price === null ? '価格未確認' : `${option.price.toLocaleString('ja-JP')}円`;
  return `${type}${detail}: ${price}`;
}
