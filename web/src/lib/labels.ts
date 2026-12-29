import type { Edition } from "./types.ts";
/** 学校種の表示名と、画面での並び。 */
export const SCHOOLS = [["幼", "幼稚園"], ["小", "小学校"], ["中", "中学校"], ["高", "高校"], ["特支", "特別支援学校"]] as const;
export const schoolName = (s: string) => SCHOOLS.find(([k]) => k === s)?.[1] ?? s;
export const NOW = "2017";
/** 改訂の時期。検索の絞り込みに使う。 */
export const ERAS = [[NOW, "いまの版"], ["2008", "2008年ごろの版"], ["1998", "1998年ごろの版"], ["1989", "1989年の版"],
  ["1977", "1977〜78年の版"], ["1968", "1968〜70年の版"], ["1958", "1958〜64年の版"]] as const;
export const isPartial = (e: Edition) => { const m = e.id.match(/-(\d{4})-(.+)$/)!; return m[1] !== m[2]; };
/** 「2017年版（いまの版）」「2003年一部改正」 */
export const editionLabel = (e: Edition) => `${e.date.slice(0, 4)}年${isPartial(e) ? "一部改正" : e.group === NOW ? "版（いまの版）" : "版"}`;
/** その年度の4月に使われていた全面改訂の版。施行日の分かる版だけで決め、分からないときは undefined。 */
export function inForce(editions: Edition[], school: string, year: number): Edition | undefined {
  return editions.filter((e) => e.school_short === school && e.has_text && !isPartial(e) && e.start && e.start <= `${year}-04-01`).sort((a, b) => a.start!.localeCompare(b.start!)).at(-1);
}
/** 章・節の番号は、学校と教科の名前を見れば分かるので省く。 */
export const shortPath = (path: string) => path.split(" / ").slice(0, -1).filter((x) => !/^第[\s　]*[0-9０-９]+[\s　]*[章節]/.test(x)).join(" › ");
const GLYPH: Record<string, string> = {
  総則: "総", 国語: "国", 社会: "社", 地理歴史: "地歴", 公民: "公", 算数: "算", 数学: "数", 理科: "理", 生活: "生", 音楽: "音", 図画工作: "図", 美術: "美", 芸術: "芸", 家庭: "家", "技術・家庭": "技家", 体育: "体", 保健体育: "保体",
  外国語: "外", 英語: "英", 外国語活動: "外", 道徳: "道", 特別の教科道徳: "道", 総合的な学習の時間: "総合", 総合的な探究の時間: "探究", 特別活動: "特活", 情報: "情", 理数: "理数", 農業: "農", 工業: "工", 商業: "商", 水産: "水", 看護: "看", 福祉: "福", 自立活動: "自", "養護・訓練": "養", 律唱: "律", 指導および指導計画作成上の留意事項: "計",
};
export const glyph = (name: string) => GLYPH[name.replace(/[(（].*/, "")] ?? name.replace(/^各/, "").slice(0, 1);
export const subjectLabel = (name: string) => name.replace("特別の教科道徳", "道徳（特別の教科）").replace("(共通)", "（全体に関わること）").replace(/^各教科$/, "各教科（全体に関わること）").replace("(専門)", "（専門教科）").replace(/\((小学部|中学部)\)/, "（$1）");
/** 改称した教科等。版を切り替えるときに同じものとして扱う。 */
export const sameSubject = (a: string, b: string) => a === b || [["道徳", "特別の教科道徳"], ["総合的な学習の時間", "総合的な探究の時間"], ["養護・訓練", "自立活動"], ["内容", "ねらい及び内容", "ねらい及び内容等"], ["指導および指導計画作成上の留意事項", "指導計画作成上の留意事項"], ["各教科", "各教科(共通)"]].some((g) => g.includes(a) && g.includes(b));
/** 解説の冊の呼び名。幼稚園は1冊だけで、教科ごとに分かれていない。 */
type Book = { school: string; name: string };
export const bookName = (b: Book) => (b.school === "幼稚園" ? "幼稚園" : `${b.school} ${b.name}`);
export const bookTitle = (b: Book) => (b.school === "幼稚園" ? b.name : `${b.school}学習指導要領解説 ${b.name}`);
