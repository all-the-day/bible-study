# -*- coding: utf-8 -*-
"""build-book-srcheads.py — 按源站 HTML 原生标签构建书报标题/大纲数据 → data/books/srcheads/

定位（用户 2026-12-31 定稿「书报应该按照源站的来，没必要自己费劲重新整理」）：
  ezoe 系 7 分类（教会与事奉类 jh、造就类 zj、福音类 gospel、读经类 reading、代售与期刊类 periodicals、
  其他 misc、传记与文集 bio 中的 ezoe writings 部分）的标题以源站 HTML 原生标签为唯一依据：
    - <div class="cn0">..<div class="cn10">：源站加粗无编号小标题（cn1=28.56px 粗体 / cn2=25.2px / cn3=21.84px）。
      进右栏「纲目」：cn0/cn1 → level 1，cn2 → level 2，cn3 → level 3，cn4+ → level 4。
    - <div class="l1">..<div class="l4">：源站编号大纲行（壹 / 一 / 1 / ａ）。
      不进右栏纲目，仅在正文里按 level 1..4 加粗。
  非 ezoe 系列与倪文集手工策展 55 章不使用本产物。

输入：
  --html-dir：本地源站 HTML 缓存目录（文件名 = md5(local_rel) + '.html'）。
输出（生成产物，不入库；deploy / APK 清单 / 离线 base 包均已包含 srcheads 前缀）：
  data/books/srcheads/{系列}-{辑}.json：
    {"series","volume","chapters": {"{book}:{chapter}": {"h":[{"t":本地行原文,"l":1..4}], "n":[...]}}}
  只写有内容的键（h/n 至少一个非空）；没有匹配上的章不写键（前端不臆测）。
  「t」一律写回本地正文中的**原行字符串**（按文档顺序游标单调匹配），保证正文行定位、
  右栏锚点与标注偏移 100% 对应，绝不改动 ch.content。

用法：
  python scripts/build-book-srcheads.py --html-dir D:/tmp/ezoe-src-cache/html
  python scripts/build-book-srcheads.py --check   # 只输出对齐率统计，不写盘
"""
import argparse
import io
import collections
import hashlib
import html as html_lib
import json
import os
import re
from html.parser import HTMLParser

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT, "data", "books", "srcheads")

# 系列 id → 源分类集合（过滤候选 + 正文指纹对账，兼容 bio 去重跳书与追加新书）
SERIES_CATS = {
    "jh": {"教会与事奉类"},
    "zj": {"造就类"},
    "gospel": {"福音类"},
    "reading": {"读经类"},
    "periodicals": {"代售与期刊类"},
    "misc": {"其他"},
    "bio": {"传记、文集类"},
}

JUNK_CLASS_SUBSTR = ("modal", "prevNext", "navbar", "nav-link", "gohome", "brandtitle", "brand")
JUNK_IDS = {"chap2", "toptitle", "btt", "topwhite", "menu-left", "chaps"}
SKIP_TOC_LABELS = {"纲目", "目录"}
TAG_RE = re.compile(r"<[^>]+>")


def norm(s):
    return re.sub(r"[\s\u3000\xa0]+", "", s or "")


def clean_text(s):
    return re.sub(r"[ \t\u3000]+", " ", s or "").strip(" \u3000\t\n\r")


def _strip_divs_matching(h, pred):
    """删除满足 pred(open_tag_str) 的完整配对 div 块（支持嵌套 div 深度计数）。"""
    token_re = re.compile(r"<div\b[^>]*>|</div\s*>", re.I)
    tokens = list(token_re.finditer(h))
    spans = []
    i = 0
    while i < len(tokens):
        t = tokens[i].group(0)
        if t.startswith("</"):
            i += 1
            continue
        if pred(t):
            depth = 1
            j = i + 1
            while j < len(tokens) and depth > 0:
                tj = tokens[j].group(0)
                if tj.startswith("</"):
                    depth -= 1
                else:
                    depth += 1
                j += 1
            end_pos = tokens[j - 1].end() if j - 1 > i else tokens[i].end()
            spans.append((tokens[i].start(), end_pos))
            i = j
        else:
            i += 1
    if not spans:
        return h
    out = []
    last = 0
    for s, e in spans:
        out.append(h[last:s])
        last = e
    out.append(h[last:])
    return "".join(out)


def clean_html(raw_html):
    h = re.sub(r"<!--.*?-->", "", raw_html, flags=re.S)
    h = re.sub(r"<(script|style)\b[^>]*>.*?</\1\s*>", "", h, flags=re.S | re.I)

    def pred(tag_str):
        cm = re.search(r'class\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))', tag_str)
        cls = (cm.group(1) or cm.group(2) or cm.group(3)) if cm else ""
        im = re.search(r'id\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))', tag_str)
        bid = (im.group(1) or im.group(2) or im.group(3)) if im else ""
        return any(k in cls for k in JUNK_CLASS_SUBSTR) or bid in JUNK_IDS
    h = _strip_divs_matching(h, pred)
    mmain = re.search(r"<div[^>]*class=['\"]?main['\"]?[^>]*>", h)
    if mmain:
        h = h[mmain.start():]
    return h


class _SrcParser(HTMLParser):
    """只记录 div 块：own = 当前 div 直接文本节点累加，full = 包含子 div 的完整文本拼接。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.closed = []

    def handle_starttag(self, tag, attrs):
        if tag == "br":
            if self.stack:
                self.stack[-1]["own"] += "\n"
                self.stack[-1]["full"] += "\n"
        elif tag == "div":
            cls = (dict(attrs).get("class") or "").strip()
            self.stack.append({"cls": cls, "own": "", "full": ""})

    def handle_endtag(self, tag):
        if tag == "div" and self.stack:
            node = self.stack.pop()
            if self.stack:
                par = self.stack[-1]
                sep = " " if (par["full"] and not par["full"].endswith((" ", "\n"))) else ""
                par["full"] += sep + node["full"].strip()
            self.closed.append(node)

    def handle_data(self, data):
        if self.stack:
            self.stack[-1]["own"] += data
            self.stack[-1]["full"] += data


def extract_source_items(cleaned_html):
    """解析 cleaned_html，返回 (merged_items [(kind, level, text)], longs_set)。"""
    p = _SrcParser()
    p.feed(cleaned_html)
    merged = []
    longs = set()
    for node in p.closed:
        cls = node["cls"]
        if re.fullmatch(r"cn\d*", cls):
            t = clean_text(node["own"] if node["own"].strip() else node["full"])
            if t:
                num = int(cls[2:] or "0")
                lv = 1 if num <= 1 else (2 if num == 2 else (3 if num == 3 else 4))
                merged.append(("cn", lv, t))
                if len(norm(t)) >= 20:
                    longs.add(norm(t))
        elif re.fullmatch(r"l[1-4]", cls):
            t = clean_text(node["full"])
            t = re.sub(r"^(\S+)\s+", r"\1 ", t)
            if t:
                merged.append(("l", int(cls[1]), t))
                if len(norm(t)) >= 20:
                    longs.add(norm(t))
    # cont 段落长行（补全对账用：避免某章只有短标题而长行全在 cont）
    for m in re.finditer(r"<div[^>]*class=['\"]?cont['\"]?[^>]*>(.*?)</div>", cleaned_html, re.S):
        seg = re.sub(r"<div\b[^>]*>.*</div>", "", m.group(1), flags=re.S)
        s = norm(html_lib.unescape(TAG_RE.sub("", seg)))
        if len(s) >= 20:
            longs.add(s)
    return merged, longs


def is_toc_label_noise(t):
    s = t.strip()
    if s in SKIP_TOC_LABELS:
        return True
    if re.fullmatch(r"[0-9０-９\s]+", s):
        return True
    if re.fullmatch(r"(?:创|出|利|民|申|书|士|得|撒上|撒下|王上|王下|代上|代下|拉|尼|斯|伯|诗|箴|传|歌|赛|耶|哀|结|但|何|珥|摩|俄|拿|弥|鸿|哈|番|该|亚|玛|太|可|路|约|徒|罗|林前|林后|加|弗|腓|西|帖前|帖后|提前|提后|多|门|来|雅|彼前|彼后|约壹|约贰|约参|犹|启)[一二三四五六七八九十百零0-9０-９]+[:：0-9０-９]*", s):
        return True
    return False


NUM_PREFIX_RE = re.compile(r"^(?:[壹贰叁肆伍陆柒捌玖拾]+|[一二三四五六七八九十]+|[0-9０-９]+|[a-zA-Zａ-ｚ]|[（(][一二三四五六七八九十百零〇○0-9０-９]+[）)])\s+")


def strip_num_prefix(s):
    """去掉行首编号前缀（壹 / 一 / 1 / a / （一））及伴随空格，用于跨源格式对齐。"""
    return NUM_PREFIX_RE.sub("", (s or "").strip(), count=1)


NUM_PREFIX_RE = re.compile(r"^(?:[壹贰叁肆伍陆柒捌玖拾]+|[一二三四五六七八九十]+|[0-9０-９]+|[a-zA-Zａ-ｚ]|[（(][一二三四五六七八九十百零〇○0-9０-９]+[）)])\s+")


def strip_num_prefix(s):
    return NUM_PREFIX_RE.sub("", (s or "").strip(), count=1)


def find_local_line(target, avail_lines, cursor):
    target = target.strip()
    tn = norm(target)
    for idx, raw in avail_lines:
        if idx >= cursor and raw.strip() == target:
            return idx
    for idx, raw in avail_lines:
        if idx >= cursor and norm(raw) == tn:
            return idx
    core = strip_num_prefix(target)
    if len(norm(core)) >= 4:
        cn = norm(core)
        for idx, raw in avail_lines:
            if idx >= cursor and norm(strip_num_prefix(raw)) == cn:
                return idx
    best = -1
    for idx, raw in avail_lines:
        if idx < cursor:
            continue
        t = raw.strip()
        if len(t) >= 4 and target.startswith(t):
            rest = target[len(t):]
            if 0 < len(rest) <= 60 and re.search(r"[0-9０-９×]|[一二三四五六七八九十百零〇]+[章节]", rest) and not re.match(r"^[的了是在乃为与和及以，。；：]", rest):
                if best < 0 or idx < best:
                    best = idx
    return best


def align_chapter(content, src_items, chapter_title, book_title):
    lines = content.split("\n")
    skip_norm = {norm(chapter_title), norm(book_title)}
    non_empty = []
    lead = True
    for i, raw in enumerate(lines):
        if not raw.strip():
            continue
        if lead and norm(raw) in skip_norm:
            lead = False
            continue
        lead = False
        non_empty.append((i, raw))

    heads = []
    h_claimed = set()
    hcur = 0
    for kind, lv, text in src_items:
        if kind != "cn" or is_toc_label_noise(text):
            continue
        avail = [(idx, raw) for idx, raw in non_empty if idx >= hcur and idx not in h_claimed]
        hit = find_local_line(text, avail, hcur)
        if hit < 0:
            continue
        heads.append({"t": lines[hit].strip(), "l": lv})
        h_claimed.add(hit)
        hcur = hit + 1

    nums = []
    n_claimed = set()
    ncur = 0
    for kind, lv, text in src_items:
        if kind != "l":
            continue
        avail = [(idx, raw) for idx, raw in non_empty if idx >= ncur and idx not in n_claimed and idx not in h_claimed]
        hit = find_local_line(text, avail, ncur)
        if hit < 0:
            continue
        nums.append({"t": lines[hit].strip(), "l": lv})
        n_claimed.add(hit)
        ncur = hit + 1
    return heads, nums


def build(html_dir, check=False):
    idx_p = os.path.normpath(os.path.join(ROOT, "..", "bible", "data", "raw", "spiritual_food", "ezoe书报合辑", "目录索引.json"))
    src_by_id = {}
    cat_by_id = {}
    if os.path.isfile(idx_p):
        idx = json.load(open(idx_p, encoding="utf-8"))
        for cat in idx.get("categories", []):
            cname = cat["name"]
            for b in cat.get("books", []):
                bid = str(b.get("id"))
                chs = [(ch.get("title") or "", ch["local_rel"]) for ch in (b.get("chapters") or []) if ch.get("local_rel")]
                src_by_id[bid] = (b.get("title") or "", chs)
                cat_by_id[bid] = cname

    nums_p = os.path.join(ROOT, "data", "books", "numbers.json")
    booknum_map = collections.defaultdict(dict)
    if os.path.isfile(nums_p):
        nums = json.load(open(nums_p, encoding="utf-8"))
        for sid, arr in nums.items():
            for v, bi, bnum in arr:
                booknum_map[sid][(v, bi)] = str(bnum)

    parsed_cache = {}
    def get_html_items(local_rel):
        if local_rel in parsed_cache:
            return parsed_cache[local_rel]
        h = hashlib.md5(local_rel.encode("utf-8")).hexdigest()
        hp = os.path.join(html_dir, h + ".html")
        if not os.path.isfile(hp):
            parsed_cache[local_rel] = None
            return None
        with io.open(hp, encoding="utf-8") as f:
            raw = f.read()
        items, longs = extract_source_items(clean_html(raw))
        parsed_cache[local_rel] = (items, longs)
        return (items, longs)

    for sid, allowed_cats in SERIES_CATS.items():
        meta_p = os.path.join(ROOT, "data", "books", f"{sid}.json")
        if not os.path.isfile(meta_p):
            continue
        meta = json.load(open(meta_p, encoding="utf-8"))
        total_ch = matched_ch = ch_with_h = ch_with_n = h_total = n_total = 0
        out_files = 0
        for vi, vol_meta in enumerate(meta.get("volumes") or [], start=1):
            vol_p = os.path.join(ROOT, "data", "books", f"{sid}-{vi}.json")
            if not os.path.isfile(vol_p):
                continue
            vd = json.load(open(vol_p, encoding="utf-8"))
            mapping = {}
            for bi, bk in enumerate(vd.get("books") or []):
                bnum = booknum_map.get(sid, {}).get((vi, bi))
                candidate_src_chs = []
                if bnum and bnum in src_by_id and cat_by_id.get(bnum) in allowed_cats:
                    st, chs = src_by_id[bnum]
                    candidate_src_chs = list(chs)
                else:
                    for bid, (st, chs) in src_by_id.items():
                        if cat_by_id.get(bid) not in allowed_cats:
                            continue
                        if bk["title"] == st or (len(bk["title"]) > len(st) + 1 and bk["title"].startswith(st + "·")):
                            candidate_src_chs.extend(chs)

                book_src_items = []
                for sct, lr in candidate_src_chs:
                    r = get_html_items(lr)
                    if r:
                        book_src_items.append((sct, lr, r[0], r[1]))

                chapter_rows = []
                for ci, ch in enumerate(bk.get("chapters") or []):
                    c = ch.get("content") or ""
                    chapter_rows.append((ci, ch, c, [l.strip() for l in c.split("\n") if l.strip()]))

                for ci, ch, content, clines in chapter_rows:
                    total_ch += 1
                    if content.startswith("（本文"):
                        continue
                    jlongs = {norm(l) for l in clines if len(norm(l)) >= 20}
                    local_strip_norms = {norm(strip_num_prefix(x)) for x in clines}
                    best_it = None
                    best_score = -1.0
                    for sct, lr, items, longs in book_src_items:
                        title_eq = bool(ch.get("title") and ch["title"] == sct)
                        inter = len(jlongs & longs)
                        r = inter / max(1, min(len(jlongs), len(longs))) if longs else 0
                        cn_texts = [strip_num_prefix(t) for k, lv, t in items if k == "cn" and not is_toc_label_noise(t)]
                        cn_norms = [norm(x) for x in cn_texts if len(norm(x)) >= 3]
                        cn_hit = sum(1 for cn in cn_norms if cn in local_strip_norms)
                        score = None
                        if title_eq and (cn_hit >= 1 or r >= 0.15 or len(jlongs) < 2):
                            score = 100.0 + cn_hit + r
                        elif cn_norms and cn_hit >= 3 and cn_hit >= max(2, int(len(cn_norms) * 0.35)):
                            score = 10.0 + cn_hit
                        elif r >= 0.3 and len(jlongs) >= 3:
                            score = r
                        if score is not None and score > best_score:
                            best_score = score
                            best_it = items
                    if best_it is not None:
                        matched_ch += 1
                        heads, nums = align_chapter(content, best_it, ch.get("title"), bk.get("title"))
                        if heads or nums:
                            entry = {}
                            if heads:
                                entry["h"] = heads
                                ch_with_h += 1
                                h_total += len(heads)
                            if nums:
                                entry["n"] = nums
                                ch_with_n += 1
                                n_total += len(nums)
                            mapping[f"{bi}:{ci}"] = entry
            if not check:
                os.makedirs(OUT_DIR, exist_ok=True)
                out_p = os.path.join(OUT_DIR, f"{sid}-{vi}.json")
                doc = {"series": sid, "volume": vi, "chapters": mapping}
                tmp = out_p + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
                os.replace(tmp, out_p)
                out_files += 1
        print(f"{sid:12s}: 总章={total_ch} 源HTML对账成功={matched_ch} | 含cn标题章={ch_with_h}(共{h_total}条) 含编号大纲章={ch_with_n}(共{n_total}行) | 写盘卷={out_files}", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--html-dir", default=r"D:\tmp\ezoe-src-cache\html")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    build(args.html_dir, check=args.check)
