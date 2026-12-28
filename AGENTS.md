# 作業規則

学習指導要領アーカイブ。Pythonの `pipeline/` が公開用データを作り、Astroの `web/` が静的サイトにする。全体像は `docs/architecture.md`。

## 守ること

- **権利ゲート**: 本文・抽出テキスト・OCR・検索用の派生データは、`manifest/rights-decisions.json` に承認の記録がある資料だけを出力する。記録がなければリンクのみ。`Gate.require_text` を迂回する書き出しを作らない。
- 権利判断の追加・変更は所有者の確認を経る。根拠URLのない承認を記録しない。
- **取得先**: ビルド時の自動取得は `pipeline/fetch.py` の許可ホストだけ。旧学習指導要領は、手元で `import-historical` を実行したときだけ文部科学省の決まったページから取り、結果の `data/historical/` をコミットする（手で書き換えない）。解説も同じで、`uv run --with pymupdf python -m pipeline.cli import-commentary [id…]` の結果 `data/commentary/` をコミットする。国立教育政策研究所のERID（erid.nier.go.jp）は `robots.txt` で全自動アクセスを禁止しているため、取得処理を作らない。国会図書館WARPに保存された同じページも、WARPの `robots.txt` に従い自動取得しない。国会図書館の個人送信・館内限定資料も取得しない。
- **原文**: LODの本文は変更しない。正規化は検索と照合だけに使う。
- **コード**: 学習指導要領コードは16桁の文字列として扱い、大文字と小文字を区別する。コードのない歴史資料に架空のコードを付けない。
- **断定しない**: 見つかっていない資料は「欠落」ではなく「未調査」。機械的な新旧対応は「候補」と示す。目録の年は告示日ではない。
- `manifest/source-seed.csv` は書き換えず、補正は理由つきで `manifest/corrections.json` に書く。
- 生成AIのAPI、有料サービス、常時稼働のサーバーに依存させない。
- 公開リポジトリなので、個人情報、業務上の情報、取得した原典ファイル（HTML・PDF）をコミットしない。
- **答申**: 本文を載せない。`manifest/next-revision.json` は見出し語とページ番号だけにする。
- **画面の言葉**: LOD、コード、細目などの専門用語を見出しや操作に使わない。ふだんの言葉と公式の言葉の対応は `web/src/lib/words.ts` に足す。

## 検証

```sh
uv run pytest
uv run python -m pipeline.cli build
cd web && npm run check && npm test && npm run build && cd ..
uv run python -m pipeline.cli audit web/dist
```

`pipeline/normalize.py` と `web/src/lib/normalize.ts` は同じ規則。変えるときは両方と `tests/normalize-cases.json` を直す。

## LODの更新

`manifest/lod-sources.json` のコミット・ファイル名・SHA-256・版を更新し、配布元のライセンスが変わっていないことを確かめてから、件数の増減をPRに書く。
