# 学習指導要領アーカイブ（curriculum-archive）

学習指導要領・解説・答申・通知などの歴史的資料を収集・構造化し、横断検索と新旧比較を可能にするオープンアーカイブです。

個人が運営する非公式のプロジェクトです。文部科学省、国立教育政策研究所、国立国会図書館の公式サイトではありません。

## できること

- **検索**: 2008年改訂以降の学習指導要領の本文と、1947年以降の資料目録を、入力しながらその場で検索できます。2文字の語、旧字体、16桁の学習指導要領コードにも対応します。
- **新旧比較**: 改訂前後の項目を左右に並べ、変わった文字を示します。検索結果や本文のどの項目からも直接開けます。
- **閲覧**: 項目ごとに固定リンクがあり、出典つきの引用、解説PDFの該当ページ、教科書の単元へ進めます。
- **収録状況**: 年代・学校種・資料種ごとに、本文あり／所在を確認／未調査を示します。

## 収録範囲（2026年12月28日時点）

| 内容 | 件数 |
|---|---:|
| 資料目録（1947年〜次期改訂の答申） | 382件 |
| 本文を読める版（2008年改訂以降） | 18版・39,958項目 |
| 解説PDFのページとの対応 | 8,274件 |
| 指導要領コードを持つ教科書の単元 | 54,957件 |

1947〜2007年の版は、原典・所蔵先へのリンクと書誌だけを掲載しています。目録の382件は、分冊・別版・複数の掲載元を含みます。本文を取得済みという意味ではありません。

## 動かし方

必要なもの: [uv](https://docs.astral.sh/uv/)、Node.js 22.18以降。生成AIのAPI、データベース、APIキーは使いません。

```sh
uv sync
uv run python -m pipeline.cli build    # LODを取得し、権利ゲートを通して web/public/data を作る
cd web
npm ci
npm run dev                            # http://localhost:4321/curriculum-archive/
```

検証:

```sh
uv run pytest
uv run python -m pipeline.cli audit web/dist   # npm run build の後に、公開物を監査する
cd web && npm run check && npm test
```

## ライセンス

プログラムは [MIT](LICENSE)、このプロジェクトで作ったデータは CC BY 4.0 です。外部データは配布元のライセンスを引き継ぎます。詳しくは [DATA_LICENSE.md](DATA_LICENSE.md) と [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) をご覧ください。引用には [CITATION.cff](CITATION.cff) を使えます。

設計は [docs/architecture.md](docs/architecture.md)、権利の扱いは [docs/rights-policy.md](docs/rights-policy.md)、参考文献は [docs/references.md](docs/references.md) にあります。
