/** 表計算ソフトで開ける形。式と解釈される書き出しは、先頭に ' を足して文字として扱わせる。 */
export const csv = (rows: string[][]) => "\uFEFF" + rows.map((r) => r.map((c) => `"${(/^[=+\-@\t\r]/.test(c) ? "'" + c : c).replaceAll('"', '""')}"`).join(",")).join("\r\n") + "\r\n";
