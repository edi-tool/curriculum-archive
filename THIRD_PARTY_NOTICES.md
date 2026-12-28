# 第三者のデータとソフトウェア

## データ

版・取得元・SHA-256の正本は [manifest/lod-sources.json](manifest/lod-sources.json) です。

### 学習指導要領LOD

- 作成: 教育データプラス研究会
- 公開元: https://w3id.org/jp-cos/ ／ https://github.com/jp-cos/jp-cos.github.io
- ライセンス: CC BY 4.0
- 原データ: 文部科学省「学習指導要領コードのコード表（全体版）」 https://www.mext.go.jp/a_menu/other/data_00002.htm
- 加工: 版・教科ごとに分割してJSONに変換。検索用の正規化文字列と新旧対応の候補を付加。本文の文字は変更していない

### 旧学習指導要領（1989年・1998年改訂）

- 作成・公開元: 文部科学省 https://www.mext.go.jp/a_menu/shotou/old-cs/index.htm ／ https://www.mext.go.jp/a_menu/shotou/cs/index.htm
- 取得日: 2026年12月28日
- 条件: 告示の本文は著作権法第13条第2号。掲載ページは文部科学省ウェブサイト利用規約
- 加工: HTMLを項目ごとに区切り、階層・学年・このプロジェクト独自の識別子を付けてJSONに変換。文字は変更していない。数式の画像は載せず「数式は原典を参照」と示した

### 学習指導要領解説（2017・2018年改訂、小・中・高の47冊）

- 作成・公開元: 文部科学省 https://www.mext.go.jp/a_menu/shotou/new-cs/1384661.htm
- 取得日: 2026年12月28日。冊ごとのURLとSHA-256は [manifest/commentary.json](manifest/commentary.json)
- 条件: 文部科学省ウェブサイト利用規約（公共データ利用規約 第1.0版に準拠）
- 加工: PDFから文章を取り出し、行をつないで節ごとに区切った。文字情報の誤り（括弧つきの仮名、上下に組まれた分数など）を紙面に合わせて直した。図・写真・表・付録・参考資料・協力者名簿は載せていない

### 教科書LOD

- 公開元: https://w3id.org/jp-textbook/ ／ https://github.com/jp-textbook/jp-textbook.github.io
- ライセンス: 書誌は CC0 1.0、単元情報は CC BY 4.0（教科書編修趣意書から作成されたもの）
- 加工: 学習指導要領コードを持つ単元だけを抽出してJSONに変換。教科書の本文や紙面は含まない

## ソフトウェア

配布するサイトには、実行時に読み込む第三者のライブラリやフォントを含めていません。ビルドには次を使います。

| 名称 | ライセンス |
|---|---|
| Astro、@astrojs/check | MIT |
| TypeScript | Apache-2.0 |
| PyMuPDF（解説の変換を手元で行うときだけ。配布物にも通常の依存にも含めない） | AGPL-3.0 |
| pyoxigraph | MIT または Apache-2.0 |
| jsonschema、pytest | MIT |

間接的な依存は `uv.lock` と `web/package-lock.json` に記録しています。
