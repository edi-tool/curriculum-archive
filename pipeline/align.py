"""新旧の細目を対応づける。結果は機械的な候補であり、確定した対応ではない。"""
import re
from collections import Counter, defaultdict

from .normalize import bigrams, normalize

THRESHOLD = 0.45
_NUMBER = re.compile(
    r"^\s*(第\s*[0-9０-９一二三四五六七八九十]+\s*[章節款]?|[(（][0-9０-９ア-ン]+[)）]|[0-9０-９]+(?=[\s　])|[ア-ン](?=[\s　])|[①-⑳])[\s　]*"
)


def body(text: str) -> str:
    """見出し番号を除いた照合用の本文。番号だけの変更を「変更」と数えないため。"""
    return normalize(_NUMBER.sub("", text))


def _bonus(a: dict, b: dict) -> float:
    s = 0.0
    if a.get("g") and a.get("g") == b.get("g"):
        s += 0.06
    if a.get("s") and a.get("s") == b.get("s"):
        s += 0.06
    if a.get("k") and a.get("k") == b.get("k"):
        s += 0.03
    return s


def align(left: list[dict], right: list[dict]) -> list[list]:
    """[旧の添字|None, 新の添字|None, 種別, 類似度] の列を、新版の掲載順で返す。

    種別: same=本文一致 / similar=類似による候補 / added / removed
    """
    lb, rb = [body(x["t"]) for x in left], [body(x["t"]) for x in right]
    l2r: dict[int, tuple[int, str, float]] = {}
    used: set[int] = set()

    # 1. 本文一致。同文が複数あるときは学年・科目が合うもの、次に掲載順が近いものを選ぶ
    where = defaultdict(list)
    for j, t in enumerate(rb):
        where[t].append(j)
    for i, t in enumerate(lb):
        cands = [j for j in where.get(t, ()) if j not in used] if t else []
        if cands:
            j = max(cands, key=lambda j: (_bonus(left[i], right[j]), -abs(i / len(lb) - j / len(rb))))
            l2r[i] = (j, "same", 1.0)
            used.add(j)

    # 2. 類似。文字2-gramのDice係数で候補を作り、高い順に1対1で確定する
    rgrams = {j: bigrams(rb[j]) for j in range(len(right)) if j not in used and len(rb[j]) >= 4}
    index = defaultdict(list)
    for j, g in rgrams.items():
        for x in g:
            index[x].append(j)
    scored = []
    for i in range(len(left)):
        if i in l2r or len(lb[i]) < 4:
            continue
        g = bigrams(lb[i])
        hits = Counter()
        for x in g:
            hits.update(index.get(x, ()))
        for j, n in hits.items():
            dice = 2 * n / (len(g) + len(rgrams[j]))
            if dice >= THRESHOLD:
                scored.append((dice + _bonus(left[i], right[j]), dice, i, j))
    scored.sort(key=lambda s: (-s[0], s[2], s[3]))
    for _, dice, i, j in scored:
        if i not in l2r and j not in used:
            l2r[i] = (j, "similar", round(dice, 2))
            used.add(j)

    # 3. 新版の順に並べ、対応のない旧項目は直前の対応項目の後ろへ差し込む
    r2l = {j: (i, kind, sc) for i, (j, kind, sc) in l2r.items()}
    pending = defaultdict(list)
    anchor = -1
    for i in range(len(left)):
        if i in l2r:
            anchor = l2r[i][0]
        else:
            pending[anchor].append(i)
    rows: list[list] = [[i, None, "removed", 0] for i in pending[-1]]
    for j in range(len(right)):
        if j in r2l:
            i, kind, sc = r2l[j]
            rows.append([i, j, kind, sc])
        else:
            rows.append([None, j, "added", 0])
        rows += [[i, None, "removed", 0] for i in pending.get(j, ())]
    return rows
