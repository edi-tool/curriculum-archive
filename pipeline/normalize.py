"""検索・照合専用の正規化。原文の表示や保存には使わない。

web/src/lib/normalize.ts と同じ規則。変えるときは両方と tests/normalize-cases.json を更新する。
"""
import re
import unicodedata

OLD_TO_NEW = str.maketrans(
    "學數國會體圖畫實驗敎聲樂單總應廣變讀寫發當對經濟歷藝術聽兒邊點區觀權處圓",
    "学数国会体図画実験教声楽単総応広変読写発当対経済歴芸術聴児辺点区観権処円",
)
_DROP = re.compile(r"[\s,，、.．。・･「」『』()\[\]〔〕【】:;]+")


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).lower().translate(OLD_TO_NEW)
    return _DROP.sub("", text)


def bigrams(norm: str) -> set[str]:
    return {norm[i : i + 2] for i in range(len(norm) - 1)} or ({norm} if norm else set())
