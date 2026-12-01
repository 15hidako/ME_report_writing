import type { BookingMethod, CupImpression, IdentityLookup, OptionVariant, RepeatIntent, RoomType, SpeechTopic, TimeSlot, VisitOption, VisitRecord } from '../types';
import {
  BODY_LABELS, CUP_IMPRESSION_LABELS, FLOW_PHASES, GENRE_LABELS,
  RATING_LABELS, SPEC_NOTE_LABELS,
} from '../types';
import { localDate } from '../date';
import { chipGroup, chipValues, esc, starValue, starWidget } from './widgets';
import { renderDownsideSuggestions, renderFlowChecks, renderNoteSuggestions, renderPhaseNoteSuggestions } from './questionnaire-candidates';
import { MAX_OPTION_VARIANTS, MAX_OPTIONS, OPTION_TYPE_LABELS } from '../options';
import { renderVoiceFields } from './voice-patterns';
import { FormValidationError, validateVisitForm, feeValue, optionCountValue, optionVariantsValue } from '../form-validation';
import { boardLinkHtml } from '../links';

const COURSE_TIMES = [70, 80, 90, 100, 110, 120].map((minutes) => `${minutes}分`);
const COURSE_FEES = Array.from({ length: 21 }, (_, index) => 10000 + index * 1000);
const LOCATION_OPTIONS = {
  prefecture: [
    { value: '東京都', label: '東京' },
    { value: '神奈川県', label: '神奈川' },
  ],
  area: ['武蔵小杉', '恵比寿', '中目黒', '新宿', '蒲田'].map((value) => ({ value, label: value })),
} as const;

type LocationField = keyof typeof LOCATION_OPTIONS;

function input(name: string, label: string, value = '', placeholder = '', type = 'text'): string {
  const attributes = type === 'url'
    ? ' inputmode="url" autocapitalize="none" spellcheck="false"'
    : type === 'number' ? ` min="0" max="${name === 'age' ? 150 : Number.MAX_SAFE_INTEGER}" step="1" inputmode="numeric"`
    // 上限がないと Chrome は年を6桁まで受け付け、4桁入れても月へ移らない
    : type === 'date' ? ' max="9999-12-31"' : '';
  return `<label class="field"><span>${label}</span>
    <input name="${name}" type="${type}"${attributes} value="${esc(value)}" placeholder="${esc(placeholder)}" /></label>`;
}

function feeInput(name: string, label: string, value: number | null | undefined): string {
  return `<label class="field"><span>${label}(円・任意)</span>
    <input name="${name}" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" inputmode="numeric"
      value="${value === null || value === undefined ? '' : esc(String(value))}" placeholder="未確認は空欄、0円は0" /></label>`;
}

function courseFields(value: string): string {
  const other = value !== '' && !COURSE_TIMES.includes(value);
  return `<label class="field"><span>コース時間</span><select name="course" aria-controls="course-other-field">
    <option value="" ${value === '' ? 'selected' : ''}>未選択</option>
    ${COURSE_TIMES.map((time) => `<option value="${time}" ${value === time ? 'selected' : ''}>${time}</option>`).join('')}
    <option value="other" ${other ? 'selected' : ''}>その他</option>
  </select></label>
  <div id="course-other-field" ${other ? '' : 'hidden'}>
    <label class="field"><span>その他のコース時間<small class="required-mark">必須</small></span>
      <input name="courseOther" type="text" value="${esc(other ? value : '')}" placeholder="例: 150分" ${other ? 'required' : 'disabled'} /></label>
  </div>`;
}

function locationField(name: LocationField, label: string, value: string): string {
  const choices = LOCATION_OPTIONS[name];
  const other = value !== '' && !choices.some((choice) => choice.value === value);
  return `<label class="field"><span>${label}<small class="required-mark">必須</small></span><select name="${name}" required aria-controls="${name}-other-field">
    <option value="" disabled ${value === '' ? 'selected' : ''}>未選択</option>
    ${choices.map((choice) => `<option value="${choice.value}" ${value === choice.value ? 'selected' : ''}>${choice.label}</option>`).join('')}
    <option value="other" ${other ? 'selected' : ''}>その他</option>
  </select></label>
  <div id="${name}-other-field" ${other ? '' : 'hidden'}>
    <label class="field"><span>その他の${name === 'prefecture' ? '都道府県' : 'エリア(駅)'}<small class="required-mark">必須</small></span>
      <input name="${name}Other" type="text" value="${esc(other ? value : '')}" ${other ? 'required' : 'disabled'} /></label>
  </div>`;
}

function courseFeeSelect(value: number | null | undefined): string {
  const selected = value === null || value === undefined ? '' : String(value);
  const legacy = value !== null && value !== undefined && !COURSE_FEES.includes(value);
  return `<label class="field"><span>コース代(円・任意)</span><select name="courseFee">
    <option value="" ${selected === '' ? 'selected' : ''}>未確認</option>
    ${COURSE_FEES.map((fee) => `<option value="${fee}" ${selected === String(fee) ? 'selected' : ''}>${fee.toLocaleString('ja-JP')}円</option>`).join('')}
    ${legacy ? `<option value="${esc(selected)}" selected>${esc(value.toLocaleString('ja-JP'))}円（既存の値）</option>` : ''}
  </select></label>`;
}

function optionItem(index: number, option?: VisitOption): string {
  const type = option?.type ?? '';
  const label = `オプション${index + 1}`;
  const custom = type !== '' && !Object.hasOwn(OPTION_TYPE_LABELS, type);
  return `<fieldset class="option-item" data-option-index="${index}">
    <legend>${label}</legend>
    <label class="field"><span>${label} タイプ</span><select name="optionType_${index}">
      <option value="" ${type === '' ? 'selected' : ''}>未選択</option>
      ${Object.entries(OPTION_TYPE_LABELS).map(([value, text]) => `<option value="${value}" ${type === value ? 'selected' : ''}>${text}</option>`).join('')}
      ${custom ? `<option value="${esc(type)}" selected>${esc(type)}（保存済みのタイプ）</option>` : ''}
    </select></label>
    ${variantSelect(index, option?.variants?.length)}
    <fieldset class="option-single">
      ${textarea(`optionDetail_${index}`, `${label} 内容`, option?.detail ?? '', '衣装の内容、追加内容など')}
      ${feeInput(`optionPrice_${index}`, `${label} 価格`, option?.price)}
    </fieldset>
    <div class="option-variants">${option?.variants?.map((variant, k) => variantRow(index, k, variant)).join('') ?? ''}</div>
  </fieldset>`;
}

function variantRow(index: number, k: number, variant?: OptionVariant): string {
  return `<fieldset class="option-variant" data-variant-index="${k}">
    <label class="field"><span>種類${k + 1}</span>
      <input name="optionVariantDetail_${index}_${k}" type="text" value="${esc(variant?.detail ?? '')}" placeholder="内容" /></label>
    <label class="field"><span>料金</span>
      <input name="optionVariantPrice_${index}_${k}" type="text" value="${esc(variant?.price ?? '')}" placeholder="2000〜4000円" /></label>
  </fieldset>`;
}

/** 種類数を選ぶと種類ごとの内容・料金欄に切り替え、未確認ならタイプ全体の内容・価格欄に戻す */
function syncVariants(item: HTMLElement): void {
  const index = Number(item.dataset.optionIndex);
  const select = item.querySelector<HTMLSelectElement>(`select[name="optionVariants_${index}"]`);
  const single = item.querySelector<HTMLFieldSetElement>('.option-single');
  const rows = item.querySelector<HTMLElement>('.option-variants');
  if (select === null || single === null || rows === null) throw new Error('オプションの種類欄が見つかりません');
  const active = select.value === '' ? 0 : Number(select.value);
  single.hidden = active > 0;
  single.disabled = active > 0;
  for (let k = rows.children.length; k < active; k++) rows.insertAdjacentHTML('beforeend', variantRow(index, k));
  for (const row of rows.querySelectorAll<HTMLFieldSetElement>('[data-variant-index]')) {
    const hidden = Number(row.dataset.variantIndex) >= active;
    row.hidden = hidden;
    row.disabled = hidden;
  }
}

function variantSelect(index: number, variants: number | undefined): string {
  const selected = variants === undefined ? '' : String(variants);
  return `<label class="field"><span>オプション${index + 1} 種類数</span><select name="optionVariants_${index}">
    <option value="" ${selected === '' ? 'selected' : ''}>未確認</option>
    ${Array.from({ length: MAX_OPTION_VARIANTS }, (_, i) => String(i + 1)).map((n) => `<option value="${n}" ${selected === n ? 'selected' : ''}>${n}種類</option>`).join('')}
  </select></label>`;
}

function optionFields(options: readonly VisitOption[] | undefined, legacy: string): string {
  const count = options === undefined ? '' : String(options.length);
  return `<label class="field"><span>オプションのタイプ数</span><select name="optionCount" aria-controls="option-fields">
    <option value="" ${count === '' ? 'selected' : ''}>未確認</option>
    ${Array.from({ length: MAX_OPTIONS + 1 }, (_, index) => `<option value="${index}" ${count === String(index) ? 'selected' : ''}>${index === 0 ? '0タイプ（なし）' : `${index}タイプ`}</option>`).join('')}
  </select></label>
  <div id="option-fields">${options?.map((option, index) => optionItem(index, option)).join('') ?? ''}</div>
  <p class="field-hint" id="option-count-status" role="status" aria-live="polite"></p>
  ${legacy === '' ? '<input type="hidden" name="optionSystem" value="" />' : `<details class="candidate-details">
    <summary>以前のオプション体系</summary>
    ${input('optionSystem', '保存済みの自由記述', legacy)}
  </details>`}`;
}

function textarea(name: string, label: string, value = '', placeholder = '', required = false, rows = 2): string {
  return `<label class="field"><span>${label}${required ? '<small class="required-mark">必須</small>' : ''}</span>
    <textarea name="${name}" rows="${rows}"${required ? ' required' : ''} placeholder="${esc(placeholder)}">${esc(value)}</textarea></label>`;
}

/** 質問票フォームのHTMLを生成。existing=編集、prefill=再訪の事前入力 */
export function renderForm(record: VisitRecord | null, revisitOf: VisitRecord | null): string {
  const r = record ?? revisitOf; // 再訪時は初回の基本情報を引き継ぐ
  const b = r?.basic;
  const isEdit = record !== null;

  const ratingRows = (Object.keys(RATING_LABELS) as (keyof typeof RATING_LABELS)[])
    .map((k) => `<div class="rating-row">
      <span class="rating-label">${RATING_LABELS[k]}</span>
      ${starWidget(k, record?.ratings[k].stars ?? 3)}
      <textarea name="note_${k}" rows="2" aria-label="${RATING_LABELS[k]}の評価理由" placeholder="★の理由">${esc(record?.ratings[k].note ?? '')}</textarea>
      ${renderNoteSuggestions(k)}
    </div>`).join('');

  const flowRows = (Object.keys(FLOW_PHASES) as (keyof typeof FLOW_PHASES)[])
    .map((k) => {
      const def = FLOW_PHASES[k];
      const sel = record?.flow[k].checks ?? [];
      return `<div class="phase">
        <h4>${def.label}</h4>
        ${renderFlowChecks(k, sel)}
        <textarea name="flownote_${k}" rows="2" aria-label="${def.label}のハイライトメモ" placeholder="ハイライトメモ(任意)">${esc(record?.flow[k].note ?? '')}</textarea>
        ${renderPhaseNoteSuggestions(k)}
      </div>`;
    }).join('');

  return `<form id="visit-form" autocomplete="off" novalidate>
  <div class="form-head">
    <p class="form-mode">${isEdit ? `編集中: #${record.seriesNo}` : revisitOf ? `再訪入力(初回: #${revisitOf.seriesNo} ${esc(revisitOf.basic.therapistName)})` : '新規入力'}</p>
    ${isEdit ? boardLinkHtml(record.id) : ''}
  </div>
  <p class="field-hint">必須：都道府県・エリア・一番良かった瞬間</p>

  <details class="sec" ${isEdit || revisitOf ? '' : 'open'}>
    <summary>A. 基本情報(予約時に事前入力OK)</summary>
    ${input('visitDate', '訪問日', record?.basic.visitDate ?? localDate(), '', 'date')}
    <label class="field"><span>時間帯</span><select name="timeSlot">
      ${(['morning', 'afternoon', 'evening', 'night'] as TimeSlot[]).map((t) => `<option value="${t}" ${(record?.basic.timeSlot ?? 'evening') === t ? 'selected' : ''}>${{ morning: '午前', afternoon: '午後', evening: '夕方', night: '夜' }[t]}</option>`).join('')}
    </select></label>
    ${locationField('prefecture', '都道府県(wakustカテゴリー)', b?.prefecture ?? '')}
    ${locationField('area', 'エリア(駅)', b?.area ?? '')}
    ${input('therapistProfileUrl', 'プロフィールURL(任意)', b?.therapistProfileUrl ?? '', 'https://', 'url')}
    <p class="field-hint" id="identity-status" role="status" aria-live="polite"></p>
    ${input('therapistName', 'セラピスト名(有料部でのみ開示)', b?.therapistName ?? '')}
    ${input('therapistXUrl', 'X URL(任意)', b?.therapistXUrl ?? '', 'https://x.com/', 'url')}
    ${input('shopUrl', '店URL(任意)', b?.shopUrl ?? '', 'https://', 'url')}
    ${input('shopName', '店名(有料部でのみ開示)', b?.shopName ?? '')}
    <div class="row2">
      ${input('age', '年齢', b?.age === null || b === undefined ? '' : String(b.age), '', 'number')}
      <label class="check"><input type="checkbox" name="ageIsEstimate" ${b?.ageIsEstimate === false ? '' : 'checked'} /> 推定</label>
    </div>
    ${courseFields(record?.basic.course ?? '')}
    ${courseFeeSelect(record?.basic.courseFee)}
    ${optionFields(record?.basic.options, b?.optionSystem ?? '')}
    ${input('optionChosen', '選択したオプション', record?.basic.optionChosen ?? '', '6K')}
    ${feeInput('optionFee', '今回のオプション代合計', record?.basic.optionFee)}
    ${feeInput('nominationFee', '指名料', record?.basic.nominationFee)}
    <label class="field"><span>部屋タイプ</span><select name="roomType">
      ${(['mansion', 'room', 'other'] as RoomType[]).map((t) => `<option value="${t}" ${(b?.roomType ?? 'mansion') === t ? 'selected' : ''}>${{ mansion: 'マンション型', room: 'ルーム型', other: 'その他' }[t]}</option>`).join('')}
    </select></label>
    <label class="field"><span>予約方法</span><select name="bookingMethod">
      ${(['x_dm', 'line', 'phone', 'web'] as BookingMethod[]).map((t) => `<option value="${t}" ${(b?.bookingMethod ?? 'web') === t ? 'selected' : ''}>${{ x_dm: 'X DM', line: 'LINE', phone: '電話', web: 'Web' }[t]}</option>`).join('')}
    </select></label>
    <label class="check important"><input type="checkbox" name="evidenceSaved" ${record?.basic.evidenceSaved ? 'checked' : ''} /> 予約スクショを保存した(規約2-1対策)</label>
  </details>

  <details class="sec" open>
    <summary>B. 評価6軸</summary>
    ${ratingRows}
  </details>

  <details class="sec" open>
    <summary>C. スペック/タグ</summary>
    <h4>系統</h4>${chipGroup('genre', Object.entries(GENRE_LABELS).map(([value, label]) => ({ value, label })), record?.spec.genre ?? [])}
    <h4>体型</h4>${chipGroup('body', Object.entries(BODY_LABELS).map(([value, label]) => ({ value, label })), record?.spec.body ?? [])}
    <h4>カップ(推定)</h4>${chipGroup('cup', 'ABCDEFGHIJ'.split('').map((c) => ({ value: c, label: c })), record?.spec.cup === null || record === null ? [] : [record.spec.cup], false)}
    ${chipGroup('cupImpression', Object.entries(CUP_IMPRESSION_LABELS).map(([value, label]) => ({ value, label })), record?.spec.cupImpression === null || record === null ? [] : [record.spec.cupImpression], false)}
    <h4>特記</h4>${chipGroup('specNotes', Object.entries(SPEC_NOTE_LABELS).map(([value, label]) => ({ value, label })), record?.spec.notes ?? [])}
    ${input('freeTags', '自由タグ(コンマ区切り)', record?.spec.freeTags.join(', ') ?? '')}
  </details>

  <details class="sec" open>
    <summary>D. 施術フロー</summary>
    ${flowRows}
    ${textarea('bestMoment', '一番良かった瞬間', record?.flow.bestMoment ?? '', '1〜2文で', true, 4)}
    ${textarea('downside', '残念ポイント(正直に・任意)', record?.flow.downside ?? '', '', false, 4)}
    ${renderDownsideSuggestions()}
  </details>

  <details class="sec" open>
    <summary>E. 臨場感素材</summary>
    ${renderVoiceFields(record?.voice)}
  </details>

  <details class="sec">
    <summary>F. 販売設定</summary>
    ${input('points', '販売ポイント案', String(record?.sales.points ?? 1000), '', 'number')}
  </details>

  <div class="actions">
    <button type="submit">保存</button>
    <button type="submit" class="primary" name="save-share">保存して共有</button>
  </div>
  <p class="field-hint" id="save-share-status" role="status" aria-live="polite"></p>
</form>`;
}

export function bindLocationFields(root: HTMLElement, onChange: () => void): void {
  for (const name of Object.keys(LOCATION_OPTIONS) as LocationField[]) {
    const select = root.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
    const otherField = root.querySelector<HTMLElement>(`#${name}-other-field`);
    const otherInput = root.querySelector<HTMLInputElement>(`input[name="${name}Other"]`);
    if (select === null || otherField === null || otherInput === null) throw new Error('所在地の入力欄が見つかりません');
    select.value = select.querySelector<HTMLOptionElement>('option[selected]')?.value ?? '';
    const syncOther = (): void => {
      const active = select.value === 'other';
      otherField.hidden = !active;
      otherInput.disabled = !active;
      otherInput.required = active;
    };
    syncOther();
    select.addEventListener('change', () => {
      syncOther();
      onChange();
    });
  }
}

export function bindCourseFields(root: HTMLElement, onChange: () => void): void {
  const course = root.querySelector<HTMLSelectElement>('select[name="course"]');
  const fee = root.querySelector<HTMLSelectElement>('select[name="courseFee"]');
  const otherField = root.querySelector<HTMLElement>('#course-other-field');
  const otherInput = root.querySelector<HTMLInputElement>('input[name="courseOther"]');
  if (course === null || fee === null || otherField === null || otherInput === null) {
    throw new Error('コースの入力欄が見つかりません');
  }
  for (const select of [course, fee]) {
    select.value = select.querySelector<HTMLOptionElement>('option[selected]')?.value ?? '';
  }
  const syncOther = (): void => {
    const active = course.value === 'other';
    otherField.hidden = !active;
    otherInput.disabled = !active;
    otherInput.required = active;
  };
  syncOther();
  course.addEventListener('change', () => {
    syncOther();
    onChange();
  });
  fee.addEventListener('change', onChange);
}

export function bindOptionFields(root: HTMLElement, onChange: () => void): void {
  const count = root.querySelector<HTMLSelectElement>('select[name="optionCount"]');
  const fields = root.querySelector<HTMLElement>('#option-fields');
  const status = root.querySelector<HTMLElement>('#option-count-status');
  if (count === null || fields === null || status === null) throw new Error('オプションの入力欄が見つかりません');
  for (const select of [count, ...fields.querySelectorAll<HTMLSelectElement>('select')]) {
    select.value = select.querySelector<HTMLOptionElement>('option[selected]')?.value ?? '';
  }
  const sync = (): void => {
    const active = optionCountValue(count.value) ?? 0;
    for (let index = fields.children.length; index < active; index++) {
      fields.insertAdjacentHTML('beforeend', optionItem(index));
    }
    for (const fieldset of fields.querySelectorAll<HTMLFieldSetElement>('[data-option-index]')) {
      const hidden = Number(fieldset.dataset.optionIndex) >= active;
      fieldset.hidden = hidden;
      fieldset.disabled = hidden;
      syncVariants(fieldset);
    }
  };
  sync();
  root.addEventListener('change', (event) => {
    if (event.target === count) {
      sync();
      status.textContent = count.value === '' ? 'オプションのタイプ数は未確認です。' : `${count.value}タイプの入力欄を表示しています。`;
      onChange();
    } else if (event.target instanceof HTMLSelectElement && fields.contains(event.target)) {
      const item = event.target.closest<HTMLElement>('[data-option-index]');
      if (item !== null && event.target.name.startsWith('optionVariants_')) syncVariants(item);
      onChange();
    }
  });
}

function val(form: HTMLFormElement, name: string): string {
  const el = form.elements.namedItem(name);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return el.value.trim();
  }
  return '';
}

function checked(form: HTMLFormElement, name: string): boolean {
  const el = form.elements.namedItem(name);
  return el instanceof HTMLInputElement && el.checked;
}

const clampStars = (n: number): 1 | 2 | 3 | 4 | 5 =>
  (Math.min(5, Math.max(1, Math.round(n))) as 1 | 2 | 3 | 4 | 5);

/** フォームDOMから VisitRecord を構築 */
export function collectRecord(
  formRoot: HTMLElement,
  base: {
    id: string; seriesNo: number; createdAt: string; revisitOf: string | null; postedUrl: string | null;
    identityLookup?: IdentityLookup | undefined;
  },
): VisitRecord {
  const form = formRoot.querySelector<HTMLFormElement>('#visit-form');
  if (form === null) throw new Error('フォームが見つかりません');
  const issues = validateVisitForm(form);
  if (issues.length > 0) throw new FormValidationError(issues);

  const ageStr = val(form, 'age');
  const pointsStr = val(form, 'points');
  const selectedCourse = val(form, 'course');
  const course = selectedCourse === 'other' ? val(form, 'courseOther') : selectedCourse;
  const bestMoment = val(form, 'bestMoment');
  const locationValue = (name: LocationField): string => val(form, name) === 'other' ? val(form, `${name}Other`) : val(form, name);
  const prefecture = locationValue('prefecture');
  const area = locationValue('area');
  const therapistProfileUrl = val(form, 'therapistProfileUrl');
  // 取得記録はフォームに欄がないため、同じプロフィールURLのままなら保存済みの値を引き継ぐ。
  const identityLookup = base.identityLookup?.sourceUrl === therapistProfileUrl ? base.identityLookup : undefined;

  const rating = (k: string) => ({
    stars: clampStars(starValue(formRoot, k)),
    note: val(form, `note_${k}`),
  });
  const phase = (k: string) => ({
    checks: chipValues(formRoot, `flow_${k}`),
    note: val(form, `flownote_${k}`),
  });

  const cup = chipValues(formRoot, 'cup')[0] ?? null;
  const cupImpression = (chipValues(formRoot, 'cupImpression')[0] ?? null) as CupImpression | null;
  const repeatIntent = (chipValues(formRoot, 'repeatIntent')[0] ?? 'unsure') as RepeatIntent;
  const optionCount = optionCountValue(val(form, 'optionCount'));
  const options = optionCount === undefined ? undefined : Array.from({ length: optionCount }, (_, index): VisitOption => {
    const type = val(form, `optionType_${index}`);
    const variantCount = optionVariantsValue(val(form, `optionVariants_${index}`), index);
    if (variantCount === undefined) {
      return { type, detail: val(form, `optionDetail_${index}`), price: feeValue(form, `optionPrice_${index}`, `オプション${index + 1}の価格`) };
    }
    const variants = Array.from({ length: variantCount }, (_, k): OptionVariant => ({
      detail: val(form, `optionVariantDetail_${index}_${k}`),
      price: val(form, `optionVariantPrice_${index}_${k}`),
    }));
    return { type, detail: '', variants, price: null };
  });

  return {
    id: base.id,
    seriesNo: base.seriesNo,
    createdAt: base.createdAt,
    updatedAt: new Date().toISOString(),
    revisitOf: base.revisitOf,
    postedUrl: base.postedUrl,
    basic: {
      visitDate: val(form, 'visitDate') || localDate(),
      timeSlot: (val(form, 'timeSlot') || 'evening') as TimeSlot,
      prefecture,
      area,
      shopName: val(form, 'shopName'),
      shopUrl: val(form, 'shopUrl'),
      therapistName: val(form, 'therapistName'),
      therapistProfileUrl,
      therapistXUrl: val(form, 'therapistXUrl'),
      ...(identityLookup === undefined ? {} : { identityLookup }),
      age: ageStr === '' ? null : Number(ageStr),
      ageIsEstimate: checked(form, 'ageIsEstimate'),
      course,
      courseFee: feeValue(form, 'courseFee', 'コース代'),
      optionSystem: val(form, 'optionSystem'),
      ...(options === undefined ? {} : { options }),
      optionChosen: val(form, 'optionChosen'),
      optionFee: feeValue(form, 'optionFee', 'オプション代'),
      nominationFee: feeValue(form, 'nominationFee', '指名料'),
      roomType: (val(form, 'roomType') || 'mansion') as RoomType,
      bookingMethod: (val(form, 'bookingMethod') || 'web') as BookingMethod,
      evidenceSaved: checked(form, 'evidenceSaved'),
    },
    ratings: {
      face: rating('face'), style: rating('style'), service: rating('service'),
      massage: rating('massage'), ero: rating('ero'), tolerance: rating('tolerance'),
    },
    spec: {
      genre: chipValues(formRoot, 'genre') as VisitRecord['spec']['genre'][number][],
      body: chipValues(formRoot, 'body') as VisitRecord['spec']['body'][number][],
      cup,
      cupImpression,
      notes: chipValues(formRoot, 'specNotes') as VisitRecord['spec']['notes'][number][],
      freeTags: val(form, 'freeTags').split(',').map((t) => t.trim()).filter((t) => t !== ''),
    },
    flow: {
      meeting: phase('meeting'), faceDown: phase('faceDown'), oilSp: phase('oilSp'),
      faceUp: phase('faceUp'), climax: phase('climax'), after: phase('after'),
      bestMoment,
      downside: val(form, 'downside'),
    },
    voice: {
      speechTopics: chipValues(formRoot, 'speechTopics') as SpeechTopic[],
      herLines: [val(form, 'herLine1'), val(form, 'herLine2'), val(form, 'herLine3')].filter((l) => l !== ''),
      innerVoice: [val(form, 'inner1'), val(form, 'inner2')].filter((l) => l !== ''),
      titleHook: val(form, 'titleHook'),
      repeatIntent,
    },
    sales: {
      // 数値の 0 は未入力ではない。空だけ 100 にし、非数は検証側で落とす
      points: pointsStr === '' ? 1000 : Number(pointsStr),
      articleType: base.revisitOf === null ? 'single' : 'revisit',
    },
  };
}
