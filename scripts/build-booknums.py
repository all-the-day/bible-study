#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build-booknums.py — 统一书号目录 → data/books/booknums.json

流水线位置：
  ../bible/.../spiritual_food/_catalog/spine.json（书号基准：675 本，芫荽籽与 ezoe.work 同源同号）
  + data/books/numbers.json（已带号 9 系列 / 549 条，Ezoe 号 + 倪文集册号）
  + scripts/booknum-src/verify.json（numbers 外的 301 个书号的三机核验结论）
    → 本脚本 → data/books/booknums.json（生成产物，不入库，随 deploy/APK 分发）

作用（路线 A「书号做统一检索目录，多源正文保留为版本」）：按 booknum 搜书时，
无论这本书挂在哪个系列（ezoe 系列 / sg / ni / bio / fuyintiandi）都能命中——
同名同书的多个来源折叠成一个书号条目，entries 里按主次列出可进入的版本。

数据契约（与 numbers.json 位置同基数：volume 1 基、book 0 基、chapter 0 基）：
  books[] = {
    "num": "2039", "title": "包罗万有的基督", "cat": "2000 造就类", "chapters": 15,
    "status": "mapped" | "merged" | "missing" | "ambiguous",
    "entries": [
      {"series":"sg","volume":4,"book":3,"kind":"primary"},          # mapped → 可进正文
      {"series":"fuyintiandi","volume":1,"book":16,"kind":"target",  # merged → 已并入的目标
       "chapter":0,"chapterTitle":"有神"}                             #   有 chapter 才可精确跳章
    ],
    "note": "..."                                                    # ambiguous 的说明
  }

status 语义（GPT 核定）：
  mapped    = 库内有对应书 → entries 为主入口（同号多书时多条，如 1055 福音问答六十题 8 部）
  merged    = 源侧 duplicate/absorbed，已并入某母书/别系列 → entries 指向目标
  missing   = 库内无（需补抓 ezoe 线上，暂不给正文入口）
  ambiguous = 证据不足/多候选，待人工核对 → 不给入口

纪律：本脚本只读现成数据，不改 data/books/{系列}*.json、不重排任何条目、不动 numbers.json。

用法：
    python scripts/build-booknums.py
    python scripts/build-booknums.py --check    # 只校验不写
"""
import json
import os
import sys
import collections

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "books")
NUMBERS = os.path.join(OUT, "numbers.json")
VERIFY = os.path.join(ROOT, "scripts", "booknum-src", "verify.json")
SPINE = os.path.join(ROOT, "..", "bible", "data", "raw", "spiritual_food",
                     "_catalog", "spine.json")


def main():
    check_only = "--check" in sys.argv
    if not os.path.isfile(SPINE):
        print(f"[FATAL] spine.json 不存在：{SPINE}")
        return 3
    spine = json.load(open(SPINE, encoding="utf-8"))
    hb = [b for b in spine["books"] if b.get("group") == "书报合辑"]
    nums = json.load(open(NUMBERS, encoding="utf-8"))
    verify = json.load(open(VERIFY, encoding="utf-8")).get("books") or {}

    numloc = collections.defaultdict(list)
    for sid, rows in nums.items():
        for v, b, n in rows:
            numloc[str(n)].append([sid, v, b])

    out = []
    for b in hb:
        n, t = b["num"], b["title"]
        e = {"num": n, "title": t, "cat": b["category"], "chapters": b["chapters"]}
        if n in numloc:
            e["status"] = "mapped"
            e["entries"] = [{"series": sid, "volume": v, "book": bk, "kind": "primary"}
                            for sid, v, bk in numloc[n]]
        else:
            v = verify.get(n)
            if not v:
                print(f"[FATAL] 书号 {n}《{t}》不在 numbers.json 且 verify.json 无核验记录——"
                      f"拒绝静默归为 missing（请补 scripts/booknum-src/verify.json）")
                return 3
            if v["verdict"] not in ("mapped", "absorbed", "merged_dup", "ambiguous", "missing"):
                print(f"[FATAL] 书号 {n} verify verdict 非法：{v['verdict']!r}")
                return 3
            if v["verdict"] == "mapped":
                e["status"] = "mapped"
                vv = v.get("entries") or [v]
                ents = []
                for x in vv:
                    ent = {"series": x["series"], "volume": x["volume"],
                           "book": x["book"], "kind": "primary"}
                    if x.get("chapter") is not None:
                        ent["chapter"] = x["chapter"]
                        if x.get("chapterTitle"):
                            ent["chapterTitle"] = x["chapterTitle"]
                    ents.append(ent)
                e["entries"] = ents
            elif v["verdict"] in ("absorbed", "merged_dup"):
                ent = {"series": v["series"], "volume": v["volume"],
                       "book": v["book"], "kind": "target"}
                if v.get("chapter") is not None:
                    ent["chapter"] = v["chapter"]
                    if v.get("chapterTitle"):
                        ent["chapterTitle"] = v["chapterTitle"]
                e["status"] = "merged"
                e["entries"] = [ent]
                if v.get("evidence"):
                    e["evidence"] = v["evidence"]
            elif v["verdict"] == "ambiguous":
                e["status"] = "ambiguous"
                e["entries"] = []
                e["note"] = v.get("evidence") or ""
            else:
                e["status"] = "missing"
                e["entries"] = []
        out.append(e)

    # 校验 1：书号唯一
    nums_seen = [e["num"] for e in out]
    if len(nums_seen) != len(set(nums_seen)):
        dup = [x for x in set(nums_seen) if nums_seen.count(x) > 1]
        print(f"[FATAL] 书号重复：{dup[:5]}")
        return 3
    # 校验 2：字段类型 + status/entries 一致性
    for e in out:
        if not isinstance(e["chapters"], int) or e["chapters"] < 0:
            print(f"[FATAL] {e['num']} chapters 非非负整数：{e['chapters']!r}")
            return 3
        st, ents = e["status"], e["entries"]
        if st in ("mapped", "merged") and not ents:
            print(f"[FATAL] {e['num']} status={st} 但 entries 为空")
            return 3
        if st in ("missing", "ambiguous") and ents:
            print(f"[FATAL] {e['num']} status={st} 却带 entries")
            return 3
        for ent in ents:
            if not (isinstance(ent.get("volume"), int) and isinstance(ent.get("book"), int)
                    and ent["volume"] >= 1 and ent["book"] >= 0):
                print(f"[FATAL] {e['num']} entry 位置类型/基数非法：{ent}")
                return 3
    # 校验 3：每条 entries 都能解析到现有系列/卷/书/章；chapterTitle 与元数据一致
    bad = []
    for e in out:
        for ent in e["entries"]:
            try:
                meta = json.load(open(os.path.join(OUT, f"{ent['series']}.json"),
                                      encoding="utf-8"))
                bk = meta["volumes"][ent["volume"] - 1]["books"][ent["book"]]
                chs = bk.get("chapters", [])
                if ent.get("chapter") is not None:
                    if not isinstance(ent["chapter"], int) or ent["chapter"] < 0 or ent["chapter"] >= len(chs):
                        bad.append((e["num"], "chapter oob"))
                    elif ent.get("chapterTitle") and ent["chapterTitle"] != chs[ent["chapter"]]:
                        bad.append((e["num"], "chapterTitle 不符", ent["chapterTitle"][:20], chs[ent["chapter"]][:20]))
            except Exception as exc:  # noqa: BLE001
                bad.append((e["num"], ent.get("series"), ent.get("volume"),
                            ent.get("book"), str(exc)[:60]))
    if bad:
        print(f"[FATAL] entries 校验失败（{len(bad)} 条），拒绝写出：{bad[:5]}")
        return 3

    cnt = collections.Counter(e["status"] for e in out)
    print(f"[booknums] {len(out)} 书号：{dict(cnt)}")
    if check_only:
        return 0
    path = os.path.join(OUT, "booknums.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "source": "spine.json + numbers.json + booknum-src/verify.json",
                   "books": out}, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)
    print(f"[booknums] 写出 {path}（{os.path.getsize(path)} 字节）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
