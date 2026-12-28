/** 表を文字だけで写すときの形。列はタブ、行は改行で区切り、結合されたセルの2つ目以降は空欄にして列をそろえる。 */
export function tableText(rows: { text: string; r?: number; c?: number }[][]): string {
  const open: number[] = []; // 列ごとの、上の行から続いている残り行数
  return rows.map((row) => {
    const out: string[] = [];
    const skip = () => { while (open[out.length]) { open[out.length]!--; out.push(""); } };
    for (const { text, r = 1, c = 1 } of row) {
      skip();
      for (let i = 0; i < c; i++) { open[out.length] = r - 1; out.push(i ? "" : text.replace(/\s+/g, " ").trim()); }
    }
    skip();
    return out.join("\t");
  }).join("\n");
}
