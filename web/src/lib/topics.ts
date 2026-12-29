// トップの「こう書かれてきた」の題材。版どうしの対応は機械で選んだ候補なので、
// 全部の版の文を並べて読み、同じ内容の移り変わりとして自然に読めるものだけを入れる。
export interface Topic { word: string; where: string; edition: string; slug: string; code: string }
const E = "elementary-2017-2017", J = "lower-secondary-2017-2017";
export const TOPICS: Topic[] = [
  { word: "時間", where: "小学校 算数", edition: E, slug: "825", code: "8250223321100000" },
  { word: "敬語", where: "小学校 国語", edition: E, slug: "821", code: "82102D3117000000" },
  { word: "水と温度", where: "小学校 理科", edition: E, slug: "826", code: "8260243121300000" },
  { word: "電流と鉄心", where: "小学校 理科", edition: E, slug: "826", code: "8260253131100000" },
  { word: "病気の予防", where: "小学校 体育", edition: E, slug: "82g", code: "82G0263731000000" },
  { word: "けがの防止", where: "小学校 体育", edition: E, slug: "82g", code: "82G0253721000000" },
  { word: "仲よく運動", where: "小学校 体育", edition: E, slug: "82g", code: "82G02A2300000000" },
  { word: "読んで考える", where: "中学校 国語", edition: J, slug: "831", code: "8310233231400000" },
  { word: "作図", where: "中学校 数学", edition: J, slug: "835", code: "8350213211100000" },
  { word: "星座の動き", where: "中学校 理科", edition: J, slug: "836", code: "8362233611200000" },
];
