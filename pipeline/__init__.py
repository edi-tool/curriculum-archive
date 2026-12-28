"""学習指導要領アーカイブのデータ処理。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "manifest"
SCHEMAS = ROOT / "schemas"
CACHE = ROOT / "private_cache"          # gitignore対象。公開ビルドには渡さない
OUT = ROOT / "web" / "public" / "data"  # 権利ゲートを通ったものだけを書き出す
