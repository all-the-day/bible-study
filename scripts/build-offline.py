#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成离线数据包清单 data/offline.json（manual offline download）。

为什么需要这个脚本：
  app 平时按需从 web 拉取数据（经文四件套 / 生命读经 / 书报 / 听抄 / 听书元数据），
  每次启动都是网络请求。用户希望像诗歌 app 那样「手动离线下载」：下载一次存本机，
  之后断网也能读。

  本脚本把「有哪些包、每个包包含哪些文件、当前版本（rev）」写成一份清单：
      data/offline.json = { version, builtAt, packs: [ {id, type, title, group, rev, files:[{path,size}], ...} ] }
  前端读这份清单，按包把文件下载到本机（web: Cache Storage；APK: 原生目录），
  走 app.js 里的 Offline.fetchOffline() 优先读本机副本。

包的组织（粒度跟着「用户怎么离线用」走，而非跟着文件走）：
  - bible:<卷缩写>  经文四件套按书卷拆：bible-text/notes/xrefs/outlines 原本各是一个 3~4MB 大 JSON；
                    下载整本圣经要 9MB 且每次启动都拉——这里按书卷拆成 4 个「卷内子文件」
                    (data/offline/bible/{缩写}.{text,notes,xrefs,outlines}.json)，一卷 ~30–170KB。
                    拆后 readChapter 仍然 sync 读 state.bibleText（ensureBibleData 按卷加载后合并），
                    全量加载时才回退原始大文件（兼容旧路径与未拆的书卷）。
  - lifereading:<卷>  生命读经按卷（原文件即按卷）
  - books:<系列>       书报按系列（含该系列全部 `{系列}-{辑}.json` 与 `{系列}.json` 元数据）
  - books:meta         books 通用小件（index/numbers/booknums/outline 各辑）
  - morning          听抄全部期（index + 各期）
  - audio            听书全部合集元数据（index + 各合集）+ 音频本体在 OSS，不在离线包内
  - small            小件数据（books.json / verses.json / persons.json / lr-titles.json / topics/*）
  - catalogs         书目录（books.json / lr-titles.json / persons.json / numbers / booknums 等冷启动需要的小件）

用法：
  python scripts/build-offline.py            # 扫描 data/ 现状，写 data/offline.json + offline/ 子文件
  python scripts/build-offline.py --check    # 只校验不写盘
"""
import gzip
import json
import os
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = DATA / "offline.json"
OFFLINE_DIR = DATA / "offline"
BIBLE_KINDS = ("text", "notes", "xrefs", "outlines")
# 小件（冷启动 + 检索 + 人物 + 专题）——离线后这些也必须在
SMALL_FILES = [
    "books.json",
    "verses.json",
    "persons.json",
    "lr-titles.json",
    "books/index.json",
    "books/numbers.json",
    "books/booknums.json",
    "topics/vitality8.json",
]


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def split_by_book(mapping, acronyms_sorted):
    """把键形如 '创1:1' / '撒上2:3' / '创1' 的字典按书卷缩写拆分。
    缩写按长度降序匹配，防 '撒' 抢走 '撒上'。"""
    out = {}
    for k, v in mapping.items():
        acr = None
        for a in acronyms_sorted:
            if k.startswith(a) and k[len(a):len(a) + 1].isdigit():
                acr = a
                break
        if acr is None:
            continue
        out.setdefault(acr, {})[k] = v
    return out


def build_bible_split(books):
    """生成 data/offline/bible/{缩写}.{text,notes,xrefs,outlines}.json，返回 {(acr,kind): size} 与各 acr rev"""
    acrs = sorted({b["acronym"] for b in books}, key=len, reverse=True)
    src = {
        "text": read_json(DATA / "bible-text.json"),
        "notes": read_json(DATA / "bible-notes.json"),
        "xrefs": read_json(DATA / "bible-xrefs.json"),
        "outlines": read_json(DATA / "bible-outlines.json"),
    }
    parts = {k: split_by_book(rel_map, acrs) for k, rel_map in src.items()}
    out_dir = OFFLINE_DIR / "bible"
    out_dir.mkdir(parents=True, exist_ok=True)
    made = {}
    for b in books:
        acr = b["acronym"]
        for kind in BIBLE_KINDS:
            payload = json.dumps(parts[kind].get(acr, {}), ensure_ascii=False, separators=(",", ":"))
            p = out_dir / f"{acr}.{kind}.json"
            p.write_text(payload, encoding="utf-8")
            made[(acr, kind)] = (p.stat().st_size, f"offline/bible/{acr}.{kind}.json")
    return made


def file_size(rel):
    p = DATA / rel
    return p.stat().st_size if p.exists() else 0


def rev_of(paths):
    """内容版本：**内容**摘要（稳定，重导出同内容不误报可更新；gzip 字节含 mtime 不稳定 →
    用「原始 JSON 路径（去 .gz）+ 大小 + 源内容哈希」或对 gz 用解压后的内容哈希）"""
    import hashlib
    h = hashlib.md5()
    for rel in sorted(paths):
        p = DATA / rel
        h.update(rel.encode("utf-8"))
        if rel.endswith(".gz") and p.exists():
            # gz 的字节含压缩时间戳，不稳定：用其源文件（去掉 .gz）或解压内容
            src = DATA / rel[:-3]
            if src.exists():
                h.update(src.read_bytes())
            else:
                with gzip.open(p, "rb") as f:
                    h.update(f.read())
        elif p.exists():
            h.update(p.read_bytes())
    return h.hexdigest()[:12]


def main():
    dry = "--check" in sys.argv
    if dry:
        # 干跑：只做只读校验（清单存在时校验其引用的 gz 都在；否则报缺清单）
        if not OUT.exists():
            print("[check] 缺 data/offline.json：先跑 python scripts/build-offline.py")
            return 1
        m = read_json(OUT)
        missing = []
        for p in m.get("packs", []):
            for f in p.get("files", []):
                if not (DATA / f["path"]).exists():
                    missing.append(f["path"])
        if missing:
            print(f"[check] 清单引用 {len(missing)} 个缺失文件（示例：{missing[:3]}）")
            return 1
        print(f"[check] OK：{len(m.get('packs', []))} 包，引用文件齐全（只读校验）")
        return 0
    books = read_json(DATA / "books.json")
    packs = []

    # ---------- 0. 基础包（冷启动 + 全部目录/检索：可离线浏览目录；具体内容按卷/系列包） ----------
    # 用 gzip 压缩（数据 JSON 压缩率 ~30%）：离线读取时前端解压回 JSON
    def gz_rel(rel):
        """压缩 data/{rel} → data/offline/{rel}.gz，返回 (相对路径, 压缩后大小)"""
        src = DATA / rel
        dst = OFFLINE_DIR / (rel + ".gz")
        dst.parent.mkdir(parents=True, exist_ok=True)
        raw = src.read_bytes()
        with gzip.open(dst, "wb", compresslevel=9) as f:
            f.write(raw)
        return "offline/" + rel + ".gz", dst.stat().st_size

    base_files = []
    for rel in ["books.json", "verses.json", "lr-titles.json", "persons.json", "books/index.json",
                "books/numbers.json", "books/booknums.json", "topics/vitality8.json"]:
        if not (DATA / rel).exists():
            continue
        r, sz = gz_rel(rel)
        base_files.append({"path": r, "size": sz})
    # 书报通用元数据与纲目（列表/检索要用；正文按系列包）
    bidx_path = DATA / "books" / "index.json"
    if bidx_path.exists():
        idx = read_json(bidx_path)
        for s2 in idx.get("series", []):
            sid = s2["id"]
            meta_rel = f"books/{sid}.json"
            if (DATA / meta_rel).exists():
                r, sz = gz_rel(meta_rel)
                base_files.append({"path": r, "size": sz})
            try:
                nvol = len(read_json(DATA / meta_rel).get("volumes", []))
            except Exception:
                nvol = 0
            for v in range(1, nvol + 1):
                op = f"books/outline/{sid}-{v}.json"
                if (DATA / op).exists():
                    r, sz = gz_rel(op)
                    base_files.append({"path": r, "size": sz})
    # 听抄清单 + 听书元数据（目录/搜索用）
    for rel in ["morning/index.json", "audio/index.json"]:
        if (DATA / rel).exists():
            r, sz = gz_rel(rel)
            base_files.append({"path": r, "size": sz})
    if (DATA / "audio/index.json").exists():
        aidx = read_json(DATA / "audio/index.json")
        for c2 in aidx.get("collections", []):
            rel = f"audio/{c2['id']}.json"
            if (DATA / rel).exists():
                r, sz = gz_rel(rel)
                base_files.append({"path": r, "size": sz})
    packs.append({
        "id": "base", "type": "base", "group": "基础",
        "title": "目录与检索数据（必需）",
        "rev": rev_of([f["path"] for f in base_files]), "files": base_files,
    })

    # ---------- 1. 圣经经文（合并大类：全部 66 卷的 4 个 gz 小包 → 1 个包） ----------
    made = build_bible_split(books)
    for k in list(made.keys()):
        size, rel = made[k]
        rawp = DATA / rel
        gzp = OFFLINE_DIR / "bible" / (rawp.name + ".gz")
        with gzip.open(gzp, "wb", compresslevel=9) as f:
            f.write(rawp.read_bytes())
        made[k] = (gzp.stat().st_size, "offline/bible/" + rawp.name + ".gz")
        rawp.unlink(missing_ok=True)
    bible_files = []
    for b in books:
        for kind in BIBLE_KINDS:
            size, rel = made[(b["acronym"], kind)]
            bible_files.append({"path": rel, "size": size})
    packs.append({
        "id": "bible", "type": "bible", "group": "圣经",
        "title": "整本圣经（66 卷：经文 / 注解 / 串珠 / 纲目）",
        "rev": rev_of([f["path"] for f in bible_files]), "files": bible_files,
    })

    # ---------- 2. 生命读经（合并大类：全部 66 卷 → 1 个包） ----------
    lr_files = []
    if (DATA / "lifereading").exists():
        for b in books:
            rel = f"lifereading/{b['acronym']}.json"
            if not (DATA / rel).exists():
                continue
            r, sz = gz_rel(rel)
            lr_files.append({"path": r, "size": sz})
    if lr_files:
        packs.append({
            "id": "lifereading", "type": "lifereading", "group": "生命读经",
            "title": "生命读经（全部书卷）",
            "rev": rev_of([f["path"] for f in lr_files]), "files": lr_files,
        })

    # ---------- 3. 书报（合并大类：全部系列/辑 → 1 个包） ----------
    # 每个 gz 仍按辑存（{sid}-{v}.json.gz），打包时合并成一个「书报」包；单文件仍守 CF 25MB 限。
    books_files = []
    if bidx_path.exists():
        idx = read_json(bidx_path)
        for s2 in idx.get("series", []):
            sid = s2["id"]
            try:
                nvol_src = len(read_json(DATA / f"books/{sid}.json").get("volumes", []))
            except Exception:
                nvol_src = 0
            for v in range(1, 100):
                rel = f"books/{sid}-{v}.json"
                if not (DATA / rel).exists():
                    continue
                rp = DATA / rel
                if rp.stat().st_size > 25 * 1024 * 1024:
                    print(f"  跳过书报离线文件 books/{sid}-{v}.json（原始 {rp.stat().st_size/1048576:.1f}MB > CF 25MB 单文件限）")
                    continue
                r, sz = gz_rel(rel)
                books_files.append({"path": r, "size": sz})
            for v2 in range(1, nvol_src + 1):
                srel = f"books/srcheads/{sid}-{v2}.json"
                if (DATA / srel).exists():
                    sr, ssz = gz_rel(srel)
                    books_files.append({"path": sr, "size": ssz})
    if books_files:
        packs.append({
            "id": "books", "type": "books", "group": "书报",
            "title": "书报（全部系列）",
            "rev": rev_of([f["path"] for f in books_files]), "files": books_files,
        })

    # ---------- 4. 听抄（合并大类：全部期 → 1 个包） ----------
    morning_files = []
    mdir = DATA / "morning"
    if (mdir / "index.json").exists():
        midx = read_json(mdir / "index.json")
        for t in midx.get("trainings", []):
            rel = f"morning/{t['id']}.json"
            if not (DATA / rel).exists():
                continue
            r, sz = gz_rel(rel)
            morning_files.append({"path": r, "size": sz})
    if morning_files:
        packs.append({
            "id": "morning", "type": "morning", "group": "听抄",
            "title": "听抄（全部期）",
            "rev": rev_of([f["path"] for f in morning_files]), "files": morning_files,
        })

    manifest = {
        "version": 1,
        "builtAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "packs": packs,
    }
    total = sum(f["size"] for p in packs for f in p["files"])
    print(f"packs={len(packs)} files={sum(len(p['files']) for p in packs)} bytes={total/1048576:.1f}MB")
    OUT.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    print(f"写入 {OUT} ({OUT.stat().st_size} bytes)")
    # 清理孤儿：data/offline/ 下不再被清单引用的旧 gz（避免 deploy 把不再使用的文件也传上去）
    import shutil
    used = {f["path"] for p in packs for f in p["files"]}
    if OFFLINE_DIR.exists():
        removed = 0
        for f in OFFLINE_DIR.rglob("*"):
            if f.is_file():
                relpath = str(f.relative_to(DATA)).replace("\\", "/")
                if relpath not in used:
                    f.unlink()
                    removed += 1
        # 空目录也清
        for d in sorted(OFFLINE_DIR.rglob("*"), key=lambda x: -len(x.parts)):
            if d.is_dir() and not any(d.iterdir()):
                d.rmdir()
        if removed:
            print(f"清理孤儿离线文件 {removed} 个")
    return 0


if __name__ == "__main__":
    sys.exit(main() or 0)
