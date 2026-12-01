// schema/visit-record.schema.json と1対1対応する型定義(真実源はスキーマ)

export type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'night';
export type RoomType = 'mansion' | 'room' | 'other';
export type BookingMethod = 'x_dm' | 'line' | 'phone' | 'web';
export type Genre =
  | 'gal' | 'seiso' | 'oneesan' | 'imouto'
  | 'jukujo' | 'model' | 'genki' | 'cool'
  | 'natural'
  | 'flashy_impression'
  | 'calm_impression'
  | 'friendly_impression'
  | 'sporty';
export type BodyType =
  | 'petite' | 'slender' | 'muchimuchi' | 'glamour' | 'tall'
  | 'average_build'
  | 'delicate_impression'
  | 'long_limbs_impression';
export type SpecNote =
  | 'ex_menesu' | 'newbie' | 'just_joined' | 'tattoo' | 'nail' | 'tanned'
  | 'short_hair'
  | 'bob_hair'
  | 'medium_hair'
  | 'long_hair'
  | 'black_hair'
  | 'brown_hair'
  | 'light_hair_color'
  | 'straight_hair'
  | 'wavy_hair'
  | 'light_makeup'
  | 'flashy_makeup'
  | 'glasses';
export type CupImpression = 'as_seen' | 'padded_suspect' | 'beyond_expectation';
export type RepeatIntent = 'definitely' | 'yes' | 'no' | 'unsure';
export type ArticleType = 'single' | 'revisit';

export interface Rating {
  readonly stars: 1 | 2 | 3 | 4 | 5;
  readonly note: string;
}

export interface Phase {
  readonly checks: readonly string[];
  readonly note: string;
}

export interface VisitOption {
  readonly type: string;
  readonly detail: string;
  /** 同じタイプ内の種類ごとの内容と料金。あるときは上の detail と price を使わない。種類数が未確認なら省略 */
  readonly variants?: readonly OptionVariant[];
  readonly price: number | null;
}

/** オプション内の1種類。料金は「3000」「2000〜4000円」など自由に書く */
export interface OptionVariant {
  readonly detail: string;
  readonly price: string;
}

export type IdentityField = 'shopName' | 'shopUrl' | 'therapistName' | 'therapistXUrl';

/** プロフィールURLから店とセラピストの情報を取得した記録 */
export interface IdentityLookup {
  readonly sourceUrl: string;
  readonly checkedAt: string;
  /** 取得結果で埋めた項目。手入力の項目は含まない */
  readonly filled: readonly IdentityField[];
  /**
   * プロフィールページに載っている年齢。サムネイルの配色だけに使い、記事には出さない。
   * null はページに年齢がなかったこと、undefined はまだ確かめていないことを表す
   */
  readonly hpAge?: number | null;
}

export interface BasicInfo {
  readonly visitDate: string;
  readonly timeSlot: TimeSlot;
  readonly prefecture: string;
  readonly area: string;
  readonly shopName: string;
  readonly shopUrl: string;
  readonly therapistName: string;
  readonly therapistProfileUrl: string;
  readonly therapistXUrl: string;
  readonly identityLookup?: IdentityLookup;
  readonly age: number | null;
  readonly ageIsEstimate: boolean;
  readonly course: string;
  readonly courseFee?: number | null;
  readonly optionSystem: string;
  readonly options?: readonly VisitOption[];
  readonly optionChosen: string;
  readonly optionFee?: number | null;
  readonly nominationFee: number | null;
  readonly roomType: RoomType;
  readonly bookingMethod: BookingMethod;
  readonly evidenceSaved: boolean;
}

export interface Ratings {
  readonly face: Rating;
  readonly style: Rating;
  readonly service: Rating;
  readonly massage: Rating;
  readonly ero: Rating;
  readonly tolerance: Rating;
}

export interface Spec {
  readonly genre: readonly Genre[];
  readonly body: readonly BodyType[];
  readonly cup: string | null;
  readonly cupImpression: CupImpression | null;
  readonly notes: readonly SpecNote[];
  readonly freeTags: readonly string[];
}

export interface Flow {
  readonly meeting: Phase;
  readonly faceDown: Phase;
  readonly oilSp: Phase;
  readonly faceUp: Phase;
  readonly climax: Phase;
  readonly after: Phase;
  readonly bestMoment: string;
  readonly downside: string;
}

export type SpeechTopic = 'welcome' | 'preference_check' | 'conversation' | 'aftercare';

export interface Voice {
  readonly speechTopics?: readonly SpeechTopic[];
  readonly herLines: readonly string[];
  readonly innerVoice: readonly string[];
  readonly titleHook: string;
  readonly repeatIntent: RepeatIntent;
}

export interface Sales {
  readonly points: number;
  readonly articleType: ArticleType;
}

export interface VisitRecord {
  readonly id: string;
  readonly seriesNo: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revisitOf: string | null;
  readonly postedUrl: string | null;
  readonly basic: BasicInfo;
  readonly ratings: Ratings;
  readonly spec: Spec;
  readonly flow: Flow;
  readonly voice: Voice;
  readonly sales: Sales;
}

export const RATING_LABELS: Record<keyof Ratings, string> = {
  face: '顔',
  style: 'スタイル',
  service: '接客',
  massage: 'マッサージ技術',
  ero: '過激施術',
  tolerance: '寛容度',
};

/** 記事の「有料部分の内容」などで6軸の中身を示す定型の呼び名 */
export const RATING_AXES_SUMMARY = `★評価(${Object.values(RATING_LABELS).join('/')})`;

export const GENRE_LABELS: Record<Genre, string> = {
  gal: 'ギャル', seiso: '清楚', oneesan: 'お姉さん', imouto: '妹系',
  jukujo: '熟女', model: 'モデル系', genki: '元気系', cool: 'クール',
  natural: '自然な雰囲気',
  flashy_impression: '華やかな雰囲気',
  calm_impression: '落ち着いた雰囲気',
  friendly_impression: '親しみやすい雰囲気',
  sporty: 'スポーティーな印象',
};

export const BODY_LABELS: Record<BodyType, string> = {
  petite: '小柄', slender: 'スレンダー', muchimuchi: 'ムチムチ',
  glamour: 'グラマー', tall: '長身',
  average_build: '標準的な体格',
  delicate_impression: '華奢な印象',
  long_limbs_impression: '手足が長い印象',
};

export const SPEC_NOTE_LABELS: Record<SpecNote, string> = {
  ex_menesu: '元メンエス経験者', newbie: '新人', just_joined: '入店したて',
  tattoo: 'タトゥー', nail: 'ネイル', tanned: '日焼け',
  short_hair: 'ショートヘア',
  bob_hair: 'ボブ',
  medium_hair: 'ミディアムヘア',
  long_hair: 'ロングヘア',
  black_hair: '黒髪',
  brown_hair: '茶髪',
  light_hair_color: '明るい髪色',
  straight_hair: 'ストレートヘア',
  wavy_hair: 'ウェーブヘア',
  light_makeup: '薄めのメイク',
  flashy_makeup: '華やかなメイク',
  glasses: '眼鏡',
};

export const CUP_IMPRESSION_LABELS: Record<CupImpression, string> = {
  as_seen: '見た目通り', padded_suspect: '盛ってる疑惑',
  beyond_expectation: '期待以上',
};

export const REPEAT_LABELS: Record<RepeatIntent, string> = {
  definitely: 'リピ確', yes: 'あり', no: 'なし', unsure: '微妙',
};

export const FLOW_PHASES: Record<keyof Omit<Flow, 'bestMoment' | 'downside'>, { label: string; checks: readonly string[] }> = {
  meeting: {
    label: '対面〜シャワー',
    checks: ['KP装着', 'バスローブ', '私服対面', '会話が弾んだ'],
  },
  faceDown: {
    label: 'うつ伏せ前半',
    checks: ['指圧', 'パウダー', '圧強め', '圧弱め', '密着あり'],
  },
  oilSp: {
    label: 'オイル〜SP展開',
    checks: ['SPPN', 'MB等衣装', 'カエル足', 'TMアプローチ', 'BK', 'キワ攻め(KWKW)'],
  },
  faceUp: {
    label: '仰向け',
    checks: ['上半身ケア', 'またがり', 'ロック', '絶景'],
  },
  climax: {
    label: 'クライマックス',
    checks: ['HJ', 'SKR', '2回戦', '発展の気配'],
  },
  after: {
    label: 'その後',
    checks: ['シャワー', '会話', '次回営業トーク'],
  },
};
