import type { Edition } from "./types.ts";
export const jdate = (d: string | null) => (d ? `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8, 10)}日` : "未確認");
const origin = (e: Edition) => (e.erid_format ? `国立教育政策研究所「学習指導要領データベース」（国立国会図書館WARPの保存版） ${e.source} を加工`
  : e.source ? `文部科学省「旧学習指導要領」 ${e.source} を加工` : "文部科学省「学習指導要領コードのコード表（全体版）」を基にした学習指導要領LOD（CC BY 4.0）");
/** 出典つきの引用文から、引用した文を除いた出典の部分。 */
export const sourceOf = (n: { text: string; cite: string }) => { const quote = `「${n.text.trim()}」`; return n.cite.startsWith(quote) ? n.cite.slice(quote.length) : n.cite; };
/** 出典つきの引用文。 */
export const cite = (text: string, e: Edition, subject: string, code: string, url: string) =>
  `「${text.trim()}」（${e.name} ${subject}、${jdate(e.date)}${e.coded ? `、学習指導要領コード ${code}` : ""}）\n出典: ${origin(e)}\n${url}`;
