// 記事プロンプトで Claude が保存した店舗情報(回答フォルダの identity.json)を、記録の空欄へ自動で入れる。
// 値の採否は「店舗情報を取得」に貼ったときと同じ planLookup の規則で決め、手入力済みの値は変えない。

import { needsLookup, parseLookupResponse, planLookup, type LookupAnswer } from '../identity-lookup';
import { errText } from '../guards';
import type { VisitRecord } from '../types';
import type { LookupFile } from './local-api';

export interface LookupSync {
  /** 空欄を埋めた記録 */
  readonly updates: readonly VisitRecord[];
  /** 読めなかったファイルや採用しなかった値の理由。ボードに出す */
  readonly errors: readonly string[];
}

/**
 * まだ店舗情報が要る記録について、同じ回答フォルダのファイルから更新案を作る。
 * ファイルは回答IDで記録に結び付け、中の ref が別の記録を指していても使わない
 */
export function syncLookupFiles(records: readonly VisitRecord[], files: readonly LookupFile[], now: string): LookupSync {
  const byId = new Map(records.map((record) => [record.id, record]));
  const updates: VisitRecord[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const record = byId.get(file.recordId);
    // 取得済みの記録でも、ファイルにHP年齢があれば入れ直せるよう planLookup に判定を任せる
    if (record === undefined) continue;
    const where = `#${record.seriesNo} の店舗情報(${file.folderName})`;
    // 取得がもう要らない記録では、ファイルの不備を知らせない
    const report = (messages: readonly string[]): void => {
      if (needsLookup(record)) errors.push(...messages.map((message) => `${where}: ${message}`));
    };
    if (file.text === null) {
      report([file.error ?? '読めませんでした']);
      continue;
    }
    let answers: LookupAnswer[];
    try {
      answers = parseLookupResponse(file.text).filter((answer) => answer.ref === record.seriesNo);
    } catch (error) {
      report([errText(error)]);
      continue;
    }
    if (answers.length === 0) {
      report([`#${record.seriesNo} の結果がありません`]);
      continue;
    }
    const plan = planLookup(records, answers, now);
    updates.push(...plan.updates.map((update) => update.record));
    if (plan.updates.length === 0) report(plan.notes);
  }
  return { updates, errors };
}
