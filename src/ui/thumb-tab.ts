import type { VisitRecord } from '../types';
import { esc, toast } from './widgets';
import { canvasPng, drawThumbnail, downloadCanvasPng, LAYOUTS, PALETTES, preferredPaletteIndex } from '../thumbnail';
import type { ThumbnailLayout, WatermarkImage } from '../thumbnail';
import { errText } from '../guards';
import { articleFolderName } from '../prompt/article-files';
import { hpAgeOf } from '../identity-lookup';
import { fetchWatermark, localDataAvailable, putThumbnail } from '../board/local-api';

/**
 * サムネタブを描く。records は新しい順。
 * initialId の回答を選んだ状態で開き、指定がない・見つからないときは最新の回答を入れる。
 */
export function renderThumbTab(
  app: HTMLElement,
  records: readonly VisitRecord[],
  initialId: string | null,
  /** 販売型に対応するレイアウト。販売型が未選択なら null で、今のレイアウトを保つ */
  layoutFor: (recordId: string) => ThumbnailLayout | null = () => null,
): void {
  const initial = records.find((record) => record.id === initialId) ?? records[0];
  const recordOptions = records.map((record) => `<option value="${esc(record.id)}"${record === initial ? ' selected' : ''}>#${
    esc(String(record.seriesNo))} ${esc(record.basic.shopName)} — ${esc(record.basic.therapistName)}</option>`).join('');
  const paletteBtns = PALETTES
    .map((p, i) => `<button type="button" class="chip${i === 0 ? ' on' : ''}" data-palette="${i}">${p.name}</button>`)
    .join('');
  const layoutBtns = LAYOUTS
    .map((l, i) => `<button type="button" class="chip${i === 0 ? ' on' : ''}" data-layout="${l.id}">${l.name}</button>`)
    .join('');

  app.innerHTML = `
    <div class="thumb-form">
      ${records.length === 0 ? '' : `<label class="field"><select id="t-record" aria-label="サムネにする回答">${recordOptions}</select></label>`}
      <div class="chips" id="layout-chips">${layoutBtns}</div>
      <label class="field"><span>エリア</span><input id="t-area" placeholder="恵比寿・中目黒" /></label>
      <label class="field" data-for="names"><span>店名</span><input id="t-shop" /></label>
      <label class="field" data-for="names"><span>セラピスト名</span><input id="t-therapist" /></label>
      <label class="field" data-for="names"><span>HP年齢</span><input id="t-hp-age" type="number" min="18" max="99" step="1" inputmode="numeric" /></label>
      <label class="field" data-for="summary"><span>フック</span><input id="t-hook" placeholder="圧強KWKWテクで/SKR不可避" /></label>
      <div class="chips" id="palette-chips">${paletteBtns}</div>
      <div class="actions">
        <button id="t-draw" class="primary">プレビュー更新</button>
        <button id="t-download">PNG保存</button>
      </div>
    </div>
    <canvas id="thumb-canvas" class="thumb-preview"></canvas>`;

  const canvas = document.getElementById('thumb-canvas') as HTMLCanvasElement;
  const input = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;
  /** 入力欄を回答の値で入れ直す。レイアウトと配色の選択は変えない */
  const fill = (record: VisitRecord | undefined): void => {
    input('t-area').value = record?.basic.area ?? '';
    input('t-shop').value = record?.basic.shopName ?? '';
    input('t-therapist').value = record?.basic.therapistName ?? '';
    input('t-hook').value = record?.voice.titleHook ?? '';
    const age = record === undefined ? null : hpAgeOf(record);
    input('t-hp-age').value = age === null ? '' : String(age);
  };
  fill(initial);
  let paletteIdx = 0;
  let layout: ThumbnailLayout = LAYOUTS[0]!.id;
  let watermark: WatermarkImage | null = null;
  const showFields = (): void => {
    document.querySelectorAll<HTMLElement>('.thumb-form [data-for]').forEach((el) => {
      el.hidden = el.dataset['for'] !== layout;
    });
  };
  const selectLayout = (next: ThumbnailLayout): void => {
    layout = next;
    document.querySelectorAll<HTMLElement>('#layout-chips .chip').forEach((c) => c.classList.toggle('on', c.dataset['layout'] === next));
    showFields();
  };
  /** HPの表記年齢。空欄や数字でなければ null */
  const hpAge = (): number | null => {
    const raw = input('t-hp-age').value.trim();
    const age = Number(raw);
    return raw === '' || !Number.isInteger(age) ? null : age;
  };
  /** 今のレイアウトとHP年齢に合う配色へ切り替える。決まらなければ今の配色を保つ */
  const followPalette = (): void => {
    const palette = preferredPaletteIndex(layout, hpAge());
    if (palette !== null) selectPalette(palette);
  };
  const selectPalette = (index: number): void => {
    paletteIdx = index;
    document.querySelectorAll<HTMLElement>('#palette-chips .chip').forEach((c) => c.classList.toggle('on', c.dataset['palette'] === String(index)));
  };
  /** 選んだ回答に販売型があれば、対応するレイアウトと優先の配色へ切り替える。手で切り替えられるまま残す */
  const followAngle = (record: VisitRecord | undefined): void => {
    const next = record === undefined ? null : layoutFor(record.id);
    if (record === undefined || next === null) return;
    selectLayout(next);
    followPalette();
  };
  const redraw = (): void => {
    const get = (id: string): string => input(id).value.trim();
    drawThumbnail(canvas, {
      area: get('t-area') || 'エリア未入力',
      shopName: get('t-shop'),
      therapistName: get('t-therapist'),
      hook: get('t-hook'),
    }, PALETTES[paletteIdx] ?? PALETTES[0]!, layout, watermark);
  };
  document.getElementById('layout-chips')?.addEventListener('click', (event) => {
    const chip = (event.target as HTMLElement).closest<HTMLElement>('button[data-layout]');
    const next = LAYOUTS.find((l) => l.id === chip?.dataset['layout']);
    if (chip === null || next === undefined) return;
    selectLayout(next.id);
    redraw();
  });
  showFields();
  followAngle(initial);
  document.getElementById('t-record')?.addEventListener('change', (event) => {
    const id = (event.target as HTMLSelectElement).value;
    const record = records.find((item) => item.id === id);
    fill(record);
    followAngle(record);
    redraw();
  });
  document.getElementById('palette-chips')?.addEventListener('click', (event) => {
    const chip = (event.target as HTMLElement).closest('button[data-palette]');
    if (chip === null) return;
    paletteIdx = Number(chip.getAttribute('data-palette'));
    document.querySelectorAll('#palette-chips .chip').forEach((c) => c.classList.remove('on'));
    chip.classList.add('on');
    redraw();
  });
  input('t-hp-age').addEventListener('input', () => {
    followPalette();
    redraw();
  });
  document.getElementById('t-draw')?.addEventListener('click', redraw);
  const selectedRecord = (): VisitRecord | undefined => {
    const id = (document.getElementById('t-record') as HTMLSelectElement | null)?.value;
    return records.find((record) => record.id === id);
  };
  const saveButton = document.getElementById('t-download') as HTMLButtonElement;
  /** start.bat で開いていれば回答フォルダへ書き、API がない環境(GitHub Pages など)ではダウンロードする */
  saveButton.addEventListener('click', async () => {
    saveButton.disabled = true;
    try {
      redraw();
      const record = selectedRecord();
      const folder = record === undefined ? null : articleFolderName(record);
      if (folder !== null && await localDataAvailable()) {
        toast(`保存しました: ${await putThumbnail(folder, await canvasPng(canvas))}`);
      } else {
        downloadCanvasPng(canvas, folder === null ? `thumb-${Date.now()}.png` : `${folder}-thumb.png`);
      }
    } catch (err) {
      toast(errText(err));
    } finally {
      saveButton.disabled = false;
    }
  });
  redraw();
  void loadWatermark().then((image) => {
    if (image === null || !canvas.isConnected) return;
    watermark = image;
    redraw();
  });
}

/** data/ の透かしの写真を読む。置いていなければ写真なしで描く */
async function loadWatermark(): Promise<WatermarkImage | null> {
  try {
    const blob = await fetchWatermark();
    return blob === null ? null : await createImageBitmap(blob);
  } catch (err) {
    toast(`透かしの写真を読めませんでした: ${errText(err)}`);
    return null;
  }
}
