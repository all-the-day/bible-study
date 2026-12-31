# -*- coding: utf-8 -*-
"""build-book-ll-heads.py — 按灵粮源站 HTML 的 <b> 原生加粗标签构建标题数据 → data/books/srcheads/

定位（用户 2026-12-31 定稿「书报按照源站的来」扩展到灵粮来源）：
  灵粮各系列源在 https://pages.uoregon.edu/fyin/灵粮/ 镜像站，HTML 中用 <b>/<strong> 加粗标注标题
  （书报/课程/训练类的 <b> 与小标题高度对应，清洗掉页眉「书名/读经/祷告/训练期」后本地正文整行命中率 90–100%）。

适用系列（经实测各系列源 <b> 标签语义筛选）：
  - slat（十二篮，源 `<b>` 100% 为无编号小标题）
  - fuyintiandi（福音天地，源 `<b>` 含 〖 一、… 〗 小标题，做剥离 〖〗 归一）
  - sg（属灵书报）、th（特会信息）、jd（结晶读经）、sjzl（圣经之旅）、zlkc（真理课程）、
    smkc（生命课程）、zlyd（圣经要道）、sjyn（圣经疑难，仅匹配到的少量标题启用）、
    jkhy（健康话语的规范）、zlzt（真理专题）、zlpz（真理的辨正）、kdyf（肯定与否定）、
    jpl（解剖毒瘤）、hhls（召会历史，仅匹配到的少量标题启用）、zjgs（造就故事）、sl（拾零）、
    zsxx（职事信息）、cqxl（成全训练信息）。
  不启用源 <b> 的系列（保留原策展逻辑）：
  - ni（倪柝声文集：前两本有人工精编策展 397 条优于源 `<b>` 287 条，其余本维持现状）
  - xyzl（新约总论：200 篇旧 URL 在源站已 404 下线，仅存 62 篇 HTML 覆盖太少）
  - tllc（天路历程，`<b>` 为文学强调句非标题）、hmgq（荒漠甘泉，`<b>` 为每日经文引句非标题）。

产物 schema 与 ezoe srcheads 一致（前端统一消费，互不冲突）：
  data/books/srcheads/{系列}-{辑}.json → chapters["b:c"] = {"h":[{"t":本地原行,"l":层级}], "n":[]}
  - 带编号前缀（壹/一/1/ａ/（一））的 `<b>` 标题 → 放 n（正文分级加粗），不进右栏 TOC（与 ezoe 规则一致）；
    但**若某章源站 `<b>` 几乎全是编号行、没有无编号 cn 小标题**（如结晶读经 jd 全篇都是编号纲目），
    则把编号行按层级放入 h 进右栏纲目——保证结晶读经这类以纲目为骨架的系列右栏也有纲目可看。
  - 无编号 `<b>` 小标题 → 进 h（level 1）。
  - 所有 `t` 写回本地正文中的原行字符串（游标单调匹配），绝不修改 ch.content。
"""
import collections
import hashlib
import json
import os
import re
from html.parser import HTMLParser

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SP = os.path.normpath(os.path.join(ROOT, "..", "bible", "data", "raw", "spiritual_food"))
HTML_DIR = os.environ.get("LL_HTML_DIR", r"D:\tmp\lingliang-src-cache\html")
OUT_DIR = os.path.join(ROOT, "data", "books", "srcheads")

# 系列 id → 源目录名（与 export-spiritual.py 的 LEGACY_SERIES/其他导出映射一致）
SERIES_SRC_DIR = {
    # 经实测源 <b> 加粗标签语义明确、覆盖充分、本地整行命中率高的 15 个灵粮来源系列
    "slat": "十二篮",
    "fuyintiandi": "福音天地",
    "sg": "属灵书报",
    "th": "特会信息",
    "jd": "结晶读经",
    "sjzl": "圣经之旅",
    "smkc": "生命课程",
    "jkhy": "健康话语的规范",
    "zlzt": "真理专题",
    "zlpz": "真理的辨正",
    "kdyf": "肯定与否定",
    "jpl": "解剖毒瘤",
    "zsxx": "职事信息",
    "cqxl": "成全训练信息",
    # 注：zlkc(真理课程)/zlyd(圣经要道) 源页正文编号行未加粗，保留原策展；
    # zjgs(造就故事)/hhls(召会历史)/sl(拾零)/sjyn(圣经疑难) 源页无系统性标题加粗，保留原策展；
    # ni(倪文集前2本人工策展优于源b，其余本保留) / xyzl(源URL已下线) / tllc/hmgq(文学/经文加粗非标题) 保留。
}

HEADER_BOLD_RE = re.compile(r"(?:书名\s*[:：]|回目录|上一篇|下一篇|文集$|^十二篮)")
NUM_HEAD_RE = re.compile(r"^(?:[壹贰叁肆伍陆柒捌玖拾参]+|[一二三四五六七八九十]+|[0-9０-９]+|[a-zA-Zａ-ｚ]|[（(][一二三四五六七八九十百零〇○0-9０-９]+[）)])[\s　、.．]+")
LABELS_SKIP = {"读经", "祷告", "诗歌", "纲目", "信息", "课文", "中心思想", "背经", "课程摘要", "参考资料", "操练与实行", "问题讨论"}


def norm(s):
    return re.sub(r"[\s\u3000\xa0]+", "", s or "")


class BoldParser(HTMLParser):
    """提取源页 <b>/<strong> 块文本：跳过带 bgcolor 的页眉导航 td、跳过 <a> 链接文本、按 <br>/<p> 切分。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.bd = 0
        self.ad = 0
        self.nav = 0
        self.buf = ""
        self.blocks = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t == "td":
            st = (dict(attrs).get("bgcolor") or "").upper()
            if st and st not in ("#FFFFEC", "#F2F4FB", "#EFEAF7", "#FFFFE1", "#FFFFFF", "#FFFFCC", "#F5F5F5", "#F7F7F7", "#FFFACD", "#FFFFE0"):
                self.nav += 1
        if self.nav:
            return
        if t in ("b", "strong"):
            if self.bd == 0:
                self.buf = ""
            self.bd += 1
        elif t in ("br", "p") and self.bd > 0:
            self.buf += "\n"
        elif t == "a":
            self.ad += 1

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "td":
            if self.nav:
                self.nav -= 1
            return
        if self.nav:
            return
        if t == "a":
            self.ad = max(0, self.ad - 1)
        elif t in ("b", "strong") and self.bd > 0:
            self.bd -= 1
            if self.bd == 0:
                self.blocks.append(self.buf)
                self.buf = ""

    def handle_data(self, data):
        if not self.nav and self.bd > 0 and self.ad == 0:
            self.buf += data


def num_level_of(s):
    t = s.strip()
    if re.match(r"^[壹贰叁肆伍陆柒捌玖拾参]+[\s　]+", t):
        return 1
    if re.match(r"^[一二三四五六七八九十]+[\s　]+", t):
        return 2
    if re.match(r"^[0-9０-９]+[\s　]+", t):
        return 3
    if re.match(r"^[a-zA-Zａ-ｚ][\s　]+", t):
        return 4
    if re.match(r"^[（(][一二三四五六七八九十百零〇○0-9０-９]+[）)]", t):
        return 5
    return 0


def clean_b_items(raw_b_blocks, chapter_title, book_title):
    out = []
    seen_pos = set()
    ct_n, bt_n = norm(chapter_title), norm(book_title)
    for blk in raw_b_blocks:
        # 块内按行拆，去空白；若一行是《周X》集数标签紧贴实标题（源 HTML 里是同一 <b> 的两行），合并成一条
        segs = [re.sub(r"[ \t]+", " ", seg.replace("\u3000", " ")).strip(" \u3000\xa0") for seg in blk.split("\n")]
        segs = [x for x in segs if x]
        merged_segs = []
        i = 0
        while i < len(segs):
            cur = segs[i]
            if re.fullmatch(r"《周[一二三四五六日]》", cur) and i + 1 < len(segs):
                merged_segs.append(cur + segs[i + 1])
                i += 2
            else:
                merged_segs.append(cur)
                i += 1
        for s in merged_segs:
            # 福音天地 〖 一、… 〗：去两侧 〖〗（含只有半边/被拆到两个块里的残留）；
            # 清洗源站私用区图标字符（-）
            s = s.replace("〖", "").replace("〗", "").strip()
            s = re.sub(r"[-]", "", s)
            s = re.sub(r"\s+", " ", s).strip()
            if re.fullmatch(r"《周[一二三四五六日]》", s):
                continue   # 单独的「《周一》」集数标签不成标题（已在合并处理中与标题拼接）
            if len(s) < 2 or len(s) > 120:
                continue
            if re.fullmatch(r"[A-Za-z]{1,2}[.．]?[\s\d]*", s) and not re.match(r"^[a-zａ-ｚ][\s　]", s):
                continue
            # 纯编号碎片（「一」「二」「1.」「第一章」等）不单独成标题
            if re.fullmatch(r"(?:[壹贰叁肆伍陆柒捌玖拾一二三四五六七八九十]+|[0-9０-９]+[.．、]?|[A-Za-z]|第[一二三四五六七八九十百0-9]+[篇章节课]+)", s):
                continue
            base = re.sub(r"[\s　]+", "", s).rstrip("：:")
            if base in LABELS_SKIP or base.replace("：", "") in LABELS_SKIP:
                continue
            if len(s) < 30 and HEADER_BOLD_RE.search(s):
                continue
            # 跳过章名/书名重复行（如「第一篇 回到十字架罢」与本章标题一致、或「第四章 一个大比较」只是章名行）
            s_strip_num = re.sub(NUM_HEAD_RE, "", s).strip()
            ct_strip_num = re.sub(NUM_HEAD_RE, "", chapter_title or "").strip()
            if (s_strip_num and ct_strip_num and s_strip_num == ct_strip_num):
                continue
            if norm(s) == ct_n and ct_n:
                continue
            out.append(s)
    # 去重（保序，按全文归一化去掉重复项）
    dedup = []
    seen_n = set()
    for x in out:
        nx = norm(x)
        if nx in seen_n:
            continue
        seen_n.add(nx)
        dedup.append(x)
    return dedup


def find_line_local(target, lines, start, claimed):
    t = target.strip()
    tn = norm(t)
    for i in range(start, len(lines)):
        if i in claimed:
            continue
        s = lines[i].strip()
        if s and (s == t or norm(s) == tn):
            return i
    # 去首尾空格与「─」前后的差异：允许本地行去编号后等于源行去编号
    t_core = NUM_HEAD_RE.sub("", t).strip()
    if len(norm(t_core)) >= 4:
        tc = norm(t_core)
        for i in range(start, len(lines)):
            if i in claimed:
                continue
            if norm(NUM_HEAD_RE.sub("", lines[i]).strip()) == tc:
                return i
    return -1


def build_series_html_map(src_dir_name):
    """返回 rel → 解析后的 raw <b> blocks 列表（rel 为相对 SP 的 posix 路径）。"""
    base = os.path.join(SP, src_dir_name)
    out = {}
    if not os.path.isdir(base):
        return out
    for root, _, fns in os.walk(base):
        for fn in fns:
            if not fn.lower().endswith(".md"):
                continue
            p = os.path.join(root, fn)
            rel = os.path.relpath(p, SP).replace(os.sep, "/")
            hp = os.path.join(HTML_DIR, hashlib.md5(rel.encode("utf-8")).hexdigest() + ".html")
            if not os.path.isfile(hp):
                continue
            raw = open(hp, encoding="utf-8").read()
            bp = BoldParser()
            try:
                bp.feed(raw)
            except Exception:
                continue
            # 对应本地源 md 的归一化文本（剥标题/尾部元数据），供快速配章验证
            md_txt = open(p, encoding="utf-8").read()
            md_norm = norm(re.sub(r"(\*\*来源.*)", "", md_txt, flags=re.S))
            out[rel] = (bp.blocks, md_norm, fn[:-3])
    return out


def build():
    report = {}
    for sid, src_dir_name in SERIES_SRC_DIR.items():
        meta_p = os.path.join(ROOT, "data", "books", f"{sid}.json")
        if not os.path.isfile(meta_p):
            continue
        html_map = build_series_html_map(src_dir_name)
        if not html_map:
            continue
        # 建源文件内容倒排（前 12 个 >=25 字片段哈希），供按正文内容匹配本地章到源 md
        inv = collections.defaultdict(list)
        src_long_list = []
        for rel, (blocks, md_norm, stem) in html_map.items():
            # 把 md_norm 切成窗口指纹太长，直接用源 stem 与章 title 匹配 + 局部长行匹配
            idx = len(src_long_list)
            src_long_list.append((rel, blocks, md_norm, stem))
            for l in list({m.start() for m in re.finditer("", "")}):
                pass
        # 用快速 stem→url 映射 + 全文片段匹配兜底：
        # 对每本书，其源 md 目录名通常对应；我们直接用「章 title 去编号后在源 stem 中出现」预筛，再验内容片段
        meta = json.load(open(meta_p, encoding="utf-8"))
        total_ch = hit_src_ch = ch_with_h = ch_with_n = h_tot = n_tot = 0
        for vi in range(1, len(meta.get("volumes") or []) + 1):
            vol_p = os.path.join(ROOT, "data", "books", f"{sid}-{vi}.json")
            if not os.path.isfile(vol_p):
                continue
            vd = json.load(open(vol_p, encoding="utf-8"))
            mapping = {}
            for bi, bk in enumerate(vd.get("books") or []):
                # 本书对应的源 md 候选：按目录归属太复杂（属灵书报有分卷/跳过重复书），直接用全系列 html_map 按内容片段匹配本章
                for ci, ch in enumerate(bk.get("chapters") or []):
                    total_ch += 1
                    content = ch.get("content") or ""
                    if content.startswith("（本文") or len(content) < 200:
                        continue
                    # 取本地正文前 3 个 >=30 字的连续片段（每个取 24 字核心）在本系列 html_map 中搜（book_norm 存在内存里，用快速子串检索）
                    probes = []
                    for raw in content.split("\n")[:40]:
                        s = norm(raw)
                        if len(s) >= 30:
                            probes.append(s[:28])
                            if len(probes) >= 3:
                                break
                    if not probes:
                        continue
                    best_rel = None
                    best_cnt = 0
                    for rel, (blocks, md_norm, stem) in html_map.items():
                        c = sum(1 for p in probes if p in md_norm)
                        if c > best_cnt:
                            best_cnt = c
                            best_rel = rel
                    if not best_rel or best_cnt < 2:
                        continue
                    hit_src_ch += 1
                    raw_b = html_map[best_rel][0]
                    items = clean_b_items(raw_b, ch.get("title"), bk.get("title"))
                    # 统一按源文档顺序单游标对齐（h 无编号候选、n 编号候选都保留全量顺序），匹配完再拆分。
                    # 这样章首大纲行与正文展开行不会互相挤占，顺序与源站一致。
                    ordered_items = []
                    for item in items:
                        lv = num_level_of(item)
                        if lv > 0:
                            ordered_items.append(("n", lv, item))
                        else:
                            if len(item) <= 32 and not item.endswith("。"):
                                ordered_items.append(("h", 1, item))
                    lines = content.split("\n")
                    matched = []
                    claimed = set()
                    cur = 0
                    for kind, lv, text in ordered_items:
                        idx = find_line_local(text, lines, cur, claimed)
                        if idx >= 0:
                            matched.append((kind, lv, {"t": lines[idx].strip(), "l": lv}, idx))
                            claimed.add(idx)
                            cur = idx + 1
                    h_rows = [x for x in matched if x[0] == "h"]
                    n_rows = [x for x in matched if x[0] == "n"]
                    # 编号骨架章：若 h 太少而 n 充足，将 n 合并进 TOC（h）显示（按行号排序、去重）
                    if len(h_rows) < 3 and len(n_rows) >= 2:
                        merged = sorted(h_rows + n_rows, key=lambda x: x[3])
                        h_matched = [{"t": t["t"], "l": (1 if l == 1 else (2 if l == 2 else 3))} for _, l, t, _ in merged]
                        n_matched = []
                    else:
                        h_matched = [{"t": t["t"], "l": l} for _, l, t, _ in h_rows]
                        h_idx_set = {x[3] for x in h_rows}
                        n_matched = [{"t": t["t"], "l": l} for _, l, t, i in n_rows if i not in h_idx_set]
                    entry = {}
                    if h_matched:
                        entry["h"] = h_matched
                        ch_with_h += 1
                        h_tot += len(h_matched)
                    if n_matched:
                        entry["n"] = n_matched
                        ch_with_n += 1
                        n_tot += len(n_matched)
                    if entry:
                        mapping[f"{bi}:{ci}"] = entry
            if mapping:
                os.makedirs(OUT_DIR, exist_ok=True)
                out_p = os.path.join(OUT_DIR, f"{sid}-{vi}.json")
                doc = {"series": sid, "volume": vi, "chapters": mapping}
                tmp = out_p + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
                os.replace(tmp, out_p)
        print(f"{sid:12s} ({src_dir_name}): 总章={total_ch} 配到源HTML={hit_src_ch} | 含h章={ch_with_h}({h_tot}条) 含n章={ch_with_n}({n_tot}条)", flush=True)


if __name__ == "__main__":
    build()
