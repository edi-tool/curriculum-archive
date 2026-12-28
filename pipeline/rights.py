"""権利ゲート。判断が記録されていない資料は、必ず「リンクのみ」に倒す。"""
import json

from . import MANIFEST


class RightsError(RuntimeError):
    """承認のない本文を公開しようとした。"""


class Gate:
    def __init__(self, decisions: list[dict]):
        self._by_asset: dict[str, dict] = {}
        for d in decisions:
            if d["asset_id"] in self._by_asset:
                raise RightsError(f"権利判断が重複しています: {d['asset_id']}")
            self._by_asset[d["asset_id"]] = d

    @classmethod
    def load(cls) -> "Gate":
        return cls(json.loads((MANIFEST / "rights-decisions.json").read_text("utf-8")))

    def allows_text(self, asset_id: str) -> bool:
        d = self._by_asset.get(asset_id)
        return bool(
            d
            and d.get("status") == "approved"
            and d.get("text_allowed") is True
            and d.get("redistribution_allowed") is True
            and d.get("license")
            and d.get("evidence_url")
        )

    def require_text(self, *asset_ids: str) -> list[str]:
        """すべて承認済みなら判断IDを返す。1つでも欠ければ例外でビルドを止める。"""
        for a in asset_ids:
            if not self.allows_text(a):
                raise RightsError(f"本文の公開が承認されていません: {a}")
        return [self._by_asset[a]["decision_id"] for a in asset_ids]

    def approved_ids(self) -> set[str]:
        return {d["decision_id"] for a, d in self._by_asset.items() if self.allows_text(a)}
