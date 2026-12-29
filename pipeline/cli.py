"""コマンド: fetch(LOD取得) / import-historical(旧版の変換) / import-commentary(解説の変換) / build(公開データ生成) / audit(公開物の監査)"""
import argparse
import json
import sys
import time
from pathlib import Path

from . import OUT, commentary, erid, fetch, historical, release
from .audit import audit
from .rights import Gate


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="pipeline", description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("fetch", help="版を固定したLODを取得し、SHA-256を照合する")
    sub.add_parser("build", help="権利ゲートを通して公開用データを作る")
    sub.add_parser("import-historical", help="文部科学省の旧学習指導要領を取得し、data/historical に変換する")
    sub.add_parser("import-erid", help="手動保存した旧学習指導要領を data/historical に変換する")
    c = sub.add_parser("import-commentary", help="文部科学省の学習指導要領解説（PDF）を取得し、data/commentary に変換する（uv run --with pymupdf で動かす）")
    c.add_argument("ids", nargs="*", help="台帳のid。省くと全冊")
    a = sub.add_parser("audit", help="公開物を監査する")
    a.add_argument("path", nargs="?", type=Path, default=OUT)
    args = ap.parse_args()
    if args.cmd == "fetch":
        for k, p in fetch.fetch_all().items():
            print(f"{k}\t{p}")
    elif args.cmd in ("import-historical", "import-erid"):
        importer = historical if args.cmd == "import-historical" else erid
        for k, (n, m) in importer.import_all().items():
            print(f"{k}\t{n}教科等\t{m}項目")
    elif args.cmd == "import-commentary":
        for k, n, m in commentary.import_all(args.ids):
            print(f"{k}\t{n}節\t{m}字")
    elif args.cmd == "build":
        t = time.time()
        print(json.dumps(release.build(), ensure_ascii=False, indent=2))
        print(f"{time.time() - t:.1f}秒")
    else:
        problems = audit(args.path, Gate.load())
        for p in problems:
            print("NG", p, file=sys.stderr)
        print(f"監査: {'問題なし' if not problems else f'{len(problems)}件の問題'} ({args.path})")
        return 1 if problems else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
