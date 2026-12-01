import { describe, expect, it } from 'vitest';
import { fixtureRecord, withHpAgeChecked } from '../test-fixtures';
import type { VisitRecord } from '../types';
import type { LookupFile } from './local-api';
import { syncLookupFiles } from './lookup-sync';

const NOW = '2026-12-01T00:00:00.000Z';

function file(record: VisitRecord, extra: Record<string, unknown> = {}): LookupFile {
  const basic = record.basic;
  return {
    recordId: record.id,
    folderName: `000${record.seriesNo}-${record.id}`,
    text: JSON.stringify([{
      ref: record.seriesNo, profileUrl: basic.therapistProfileUrl, shopName: basic.shopName, shopUrl: null,
      therapistName: basic.therapistName, therapistXUrl: null, ...extra,
    }]),
    error: null,
  };
}

describe('記事フォルダの店舗情報の反映', () => {
  it('年齢の項目がない前からのファイルでは、HP年齢を「記載なし」にしない', () => {
    const record = fixtureRecord();
    const { updates, errors } = syncLookupFiles([record], [file(record)], NOW);
    expect(updates.map((update) => update.basic.identityLookup?.hpAge)).toEqual([undefined]);
    expect(errors).toEqual([]);
  });

  it('年齢を確かめ終えた記録にも、ファイルのHP年齢を入れる', () => {
    const record = withHpAgeChecked(fixtureRecord());
    const { updates } = syncLookupFiles([record], [file(record, { hpAge: 29 })], NOW);
    expect(updates.map((update) => update.basic.identityLookup?.hpAge)).toEqual([29]);
  });

  it('取得が要らない記録では、使わなかったファイルの理由を知らせない', () => {
    const record = withHpAgeChecked(fixtureRecord(), 29);
    expect(syncLookupFiles([record], [file(record, { hpAge: 29 })], NOW)).toEqual({ updates: [], errors: [] });
    expect(syncLookupFiles([record], [{ recordId: record.id, folderName: 'x', text: '{', error: null }], NOW)).toEqual({ updates: [], errors: [] });
  });
});
