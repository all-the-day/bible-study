#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""听书（audio）数据导出 —— 从《聖經鳥瞰》本地源目录生成 data/audio/

数据只含**元数据**（讲次标题、分片路径、时长），音频本体在阿里云 OSS，不入仓库。

来源目录结构（见 D:/document/聖經鳥瞰/AGENTS.md）：
    <NN>_<English-Short-Title>/<NN>_<English-Short-Title>[-<part>].mp3
    41 个讲次文件夹，95 个 mp3，约 2.4 GB

标题从 ID3 TIT2 取（原标签是台湾繁体，如「聖經鳥瞰35 腓立比書(一)(王生台弟兄)」），
经 opencc t2s 转简体 + 异体字补表后剥掉讲次号与讲者，得到「腓立比书」。

    python scripts/export-audio.py            # 生成 data/audio/
    python scripts/export-audio.py --check    # 只打印讲次表，不写盘

依赖：opencc-python-reimplemented（pip install opencc-python-reimplemented）；
ffprobe 可选（缺失时 durationSec 为 null，前端会在加载音频后自行补上时长）。
"""
import argparse
import glob
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'data', 'audio')

# 合集注册表（对外契约）：新增合集 = 这里加一条 + 跑一次脚本，前端零改动。
#   dir     本地源目录（讲次文件夹的父目录）
#   prefix  OSS 对象前缀（下游 URL 写死引用，不要改）
#   base    bucket 公网地址
#   speaker 讲者（剥标题用；None = 不剥）
#   rules   标题清洗规则（见 rule_id3_bokan / rule_titles_txt）
#   titles  纯文本标题表（「rules: titles_txt」时用）：每行 <讲次号>\t<title>，
#           标题表文件 <dir>/titles.txt；没有 ID3 的源（Notion 抓的 mp3）靠它取标题
SOURCES = [
    {
        'id': 'niaokan',
        'name': '鸟瞰圣经',
        'speaker': '王生台',
        'dir': 'D:/document/聖經鳥瞰',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'u8jw85vqqv/',
        'rules': 'id3_bokan',
        # 讲次分组（前端底部切换条）：不填 = 单组平铺
        'groups': [{'id': 'ot', 'name': '旧约', 'to': 23}, {'id': 'nt', 'name': '新约', 'to': 41}],
        'expect': {'lectures': 41, 'tracks': 95},   # 源侧完整性基线（AGENTS.md）
    },
    {
        'id': 'bllwyd',
        'name': '包罗万有的基督',
        'speaker': '李常受',
        'dir': 'D:/document/包罗万有的基督',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'k7q3mz9wd2/',      # 对外契约：book 音频的独立前缀，勿改
        'rules': 'titles_txt',
        # 无 ID3，标题读 <dir>/titles.txt（16 章单文件）
        'expect': {'lectures': 16, 'tracks': 16},
    },
    {
        'id': 'xsdqxxian',
        'name': '今时代神圣启示的先见－倪柝声',
        'speaker': '倪柝声',
        'dir': 'D:/document/今时代神圣启示的先见',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '6urbzl3mzd/',
        'rules': 'titles_txt',
        'expect': {'lectures': 1, 'tracks': 1},
    },
    {
        'id': 'nzssjzz',
        'name': '倪柝声弟兄见证与诗歌精选',
        'speaker': '倪柝声',
        'dir': 'D:/document/倪柝声弟兄见证与诗歌精选',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'jjea1r8ugq/',
        'rules': 'titles_txt',
        'expect': {'lectures': 9, 'tracks': 9},
    },
    {
        'id': 'dsdsm',
        'name': '得胜的生命',
        'speaker': '倪柝声',
        'dir': 'D:/document/得胜的生命',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '0jmcitl60s/',
        'rules': 'titles_txt',
        'expect': {'lectures': 11, 'tracks': 11},
    },
    {
        'id': 'wmsms',
        'name': '我们是什么',
        'speaker': None,
        'dir': 'D:/document/我们是什么',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'r9yyxciyz3/',
        'rules': 'titles_txt',
        'expect': {'lectures': 6, 'tracks': 6},
    },
    {
        'id': 'aishen',
        'name': '爱神',
        'speaker': None,
        'dir': 'D:/document/爱神',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'ktuhk9u54w/',
        'rules': 'titles_txt',
        'expect': {'lectures': 10, 'tracks': 10},
    },
    {
        'id': 'gaosuta',
        'name': '告诉祂',
        'speaker': '倪柝声',
        'dir': 'D:/document/告诉祂',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'jvsbgbhki7/',
        'rules': 'titles_txt',
        'expect': {'lectures': 12, 'tracks': 12},
    },
    {
        'id': 'zaijidu',
        'name': '在基督里',
        'speaker': '倪柝声',
        'dir': 'D:/document/在基督里',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '4mcx3bf1m8/',
        'rules': 'titles_txt',
        'expect': {'lectures': 12, 'tracks': 12},
    },
    {
        'id': 'yblh',
        'name': '亚伯拉罕以撒雅各的神',
        'speaker': '倪柝声',
        'dir': 'D:/document/亚伯拉罕以撒雅各的神',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'idd9vemo2f/',
        'rules': 'titles_txt',
        'expect': {'lectures': 12, 'tracks': 12},
    },
    {
        'id': 'zcdxyt',
        'name': '正常的基督徒信仰',
        'speaker': '倪柝声',
        'dir': 'D:/document/正常的基督徒信仰',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'fqchnhcrrg/',
        'rules': 'titles_txt',
        'expect': {'lectures': 16, 'tracks': 16},
    },
    {
        'id': 'zcdxsl',
        'name': '正常的基督徒生活',
        'speaker': '倪柝声',
        'dir': 'D:/document/正常的基督徒生活',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'kmybgh7cd5/',
        'rules': 'titles_txt',
        'expect': {'lectures': 14, 'tracks': 14},
    },
    {
        'id': 'jsdsqc',
        'name': '今时代神圣启示的传承－李常受',
        'speaker': '李常受',
        'dir': 'D:/document/今时代神圣启示的传承',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '5k854osyld/',
        'rules': 'titles_txt',
        'expect': {'lectures': 1, 'tracks': 1},
    },
    {
        'id': 'sjsmdje',
        'name': '神生命的救恩',
        'speaker': None,
        'dir': 'D:/document/神生命的救恩',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'wvfaw3kl3t/',
        'rules': 'titles_txt',
        'expect': {'lectures': 4, 'tracks': 4},
    },
    {
        'id': 'jdtgsq',
        'name': '基督的三个时期',
        'speaker': None,
        'dir': 'D:/document/基督的三个时期',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'bljvyrns4m/',
        'rules': 'titles_txt',
        'expect': {'lectures': 4, 'tracks': 4},
    },
    {
        'id': 'sdqlch',
        'name': '神的桥梁与出路',
        'speaker': None,
        'dir': 'D:/document/神的桥梁与出路',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '64ee1oews3/',
        'rules': 'titles_txt',
        'expect': {'lectures': 3, 'tracks': 3},
    },
    {
        'id': 'gjzstxx',
        'name': '给在职圣徒的信息',
        'speaker': '李常受',
        'dir': 'D:/document/给在职圣徒的信息',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'fp9q7d4etg/',
        'rules': 'titles_txt',
        'expect': {'lectures': 8, 'tracks': 8},
    },
    {
        'id': 'sdjl',
        'name': '神的经纶',
        'speaker': '李常受',
        'dir': 'D:/document/神的经纶',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'rlr3a2e4xm/',
        'rules': 'titles_txt',
        'expect': {'lectures': 24, 'tracks': 24},
    },
    {
        'id': 'zgjl_nzcjd',
        'name': '主观经历内住的基督',
        'speaker': '李常受',
        'dir': 'D:/document/主观经历内住的基督',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '6w31yi72ig/',
        'rules': 'titles_txt',
        'expect': {'lectures': 9, 'tracks': 9},
    },
    {
        'id': 'ysdjz',
        'name': '耶稣的见证',
        'speaker': None,
        'dir': 'D:/document/耶稣的见证',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': 'xpdpw4uox/',
        'rules': 'titles_txt',
        'expect': {'lectures': 11, 'tracks': 11},
    },
    {
        'id': 'ws2020',
        'name': '2020 圣经讲座',
        'speaker': '王生台',
        'dir': 'D:/AIWorkSpace/youtube/ws2020_flat',
        'base': 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/',
        'prefix': '0wjmbbleoo/',
        'rules': 'titles_txt',
        # 平铺目录：<NN>_<youtubeId>.mp3 直接位于 dir 下（无讲次文件夹），
        # 讲次号 = 文件名 NN 前缀，标题读 dir/titles.txt
        'flat_files': True,
        'expect': {'lectures': 44, 'tracks': 44},
    },
]

CN_NUM = '一二三四五六七八九十'
# opencc 不处理的异体字（台湾用字）：臓→脏、徳→德、啓→启 等按实测补
VARIANT_T2S = {'臓': '脏', '徳': '德'}

try:
    import opencc
    _T2S = opencc.OpenCC('t2s')
except ImportError:   # pragma: no cover
    _T2S = None


def _to_simplified(s):
    if _T2S is None:
        sys.exit('缺少依赖 opencc-python-reimplemented：pip install opencc-python-reimplemented')
    s = _T2S.convert(s)
    for k, v in VARIANT_T2S.items():
        s = s.replace(k, v)
    return s


def read_id3_title(path):
    """读 ID3v2 的 TIT2。只解析标签头，不读音频数据。"""
    with open(path, 'rb') as f:
        head = f.read(10)
        if head[:3] != b'ID3':
            return ''
        size = ((head[6] & 0x7F) << 21) | ((head[7] & 0x7F) << 14) | ((head[8] & 0x7F) << 7) | (head[9] & 0x7F)
        tag = f.read(size)
    i = 0
    while i < len(tag) - 10:
        fid = tag[i:i + 4]
        if fid[0:1] == b'\x00':
            break
        fsize = int.from_bytes(tag[i + 4:i + 8], 'big')
        data = tag[i + 10:i + 10 + fsize]
        if fid == b'TIT2' and data:
            enc = data[0]
            codec = 'utf-16' if enc in (1, 2) else ('utf-8' if enc == 3 else 'latin-1')
            return data[1:].decode(codec, errors='replace').replace('\x00', '').strip()
        i += 10 + fsize
    return ''


def _strip_part(title):
    """去掉标题尾部的分段标记：(一)/(五)完/五(完)/(续)/末尾单个中文数字。"""
    t = title
    for _ in range(4):
        prev = t
        t = re.sub(r'^(.*?)\s*[（(]\s*(?:完|续)\s*[）)]\s*$', r'\1', t)
        t = re.sub(r'^(.*?)\s*[（(]\s*[' + CN_NUM + r']{1,3}\s*[）)]\s*(?:完|续)?\s*$', r'\1', t)
        t = re.sub(r'^(.*?[^\s' + CN_NUM + r'])\s*[' + CN_NUM + r']{1,3}\s*(?:完|续)?\s*$', r'\1', t)
        t = re.sub(r'\s*(?:完|续)\s*$', '', t)
        if t == prev:
            break
    return t.strip()


def rule_id3_bokan(raw, speaker):
    """《鳥瞰》ID3 规则：'聖經鳥瞰35 腓立比書(一)(王生台弟兄)' → (35, '腓立比书(一)')"""
    s = _to_simplified(raw)
    m = re.match(r'^圣经鸟瞰\s*(\d+)\s*[A-Za-z]?', s)
    n = int(m.group(1)) if m else None
    s = s[m.end():] if m else s
    if speaker:
        s = re.sub(r'[（(]\s*' + re.escape(speaker) + r'弟兄\s*[）)]', '', s)
    s = s.replace('－', '-').replace('—', '-')
    return n, re.sub(r'\s+', ' ', s).strip()


def load_titles_txt(base_dir):
    """读 <dir>/titles.txt：每行 `<讲次号>\t<title>` → {讲次号: 标题}。

    无 ID3 的源（Notion 抓的 mp3，源页标题在 md/JSON 里）用这张表取标题；
    讲次号与讲次文件夹前缀（01_…）对应，解析时还会用文件夹序号兜底。"""
    path = os.path.join(base_dir, 'titles.txt')
    if not os.path.isfile(path):
        sys.exit(f'规则 titles_txt 需要标题表：{path}（每行「讲次号<TAB>标题」）')
    table = {}
    with open(path, encoding='utf-8') as f:
        for ln in f:
            ln = ln.strip()
            if not ln or ln.startswith('#'):
                continue
            num, _, title = ln.partition('\t')
            num, title = num.strip(), title.strip()
            if not num.isdigit() or not title:
                sys.exit(f'titles.txt 行格式错误（需要「讲次号<TAB>标题」）：{ln!r}')
            n = int(num)
            if n in table and table[n] != title:
                sys.exit(f'titles.txt 讲次号 {n} 重复且标题不一致：{table[n]!r} / {title!r}')
            table[n] = title
    return table


def rule_titles_txt(folder_no, titles, speaker):
    """无 ID3 规则：(讲次号, 标题) 由标题表给，讲次号缺省用文件夹序号。"""
    if folder_no not in titles:
        return None, ''
    t = titles[folder_no]
    if speaker:
        t = re.sub(r'\s*[（(]\s*' + re.escape(speaker) + r'\s*[）)]\s*$', '', t)
    return folder_no, re.sub(r'\s+', ' ', t).strip()


def probe_duration(path):
    """ffprobe 取精确时长（秒）。缺失 ffprobe 时返回 None，前端会兜底。"""
    try:
        out = subprocess.run(
            ['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
             '-of', 'default=nw=1:nk=1', path],
            capture_output=True, text=True, timeout=60)
        return int(round(float(out.stdout.strip())))
    except Exception:
        return None


def group_of(groups, n):
    if not groups:
        return None
    for g in groups:
        if n <= g['to']:
            return g['id']
    return groups[-1]['id']


def build_collection(src):
    base_dir = src['dir']
    if not os.path.isdir(base_dir):
        sys.exit(f'源目录不存在：{base_dir}')

    problems = []
    lectures = []
    titles = load_titles_txt(base_dir) if src.get('rules') == 'titles_txt' else None
    if src.get('flat_files'):
        # 平铺源：<NN>_<youtubeId>.mp3 直接在 dir 下（每个文件一讲，无讲次文件夹）
        for f in sorted(glob.glob(os.path.join(base_dir, '*.mp3'))):
            m = re.match(r'^(\d{2})_', os.path.basename(f))
            if not m:
                continue
            folder_no = int(m.group(1))
            n, title = rule_titles_txt(folder_no, titles, src.get('speaker'))
            if n is None:
                problems.append(f'{os.path.basename(f)}：标题表缺讲次号 {folder_no}')
                continue
            dur = probe_duration(f)
            lectures.append({
                'n': n,
                'title': title,
                'group': group_of(src.get('groups'), n),
                'durationSec': dur or None,
                'tracks': [{
                    'title': title,
                    'path': os.path.relpath(f, base_dir).replace('\\', '/'),
                    'bytes': os.path.getsize(f),
                    'durationSec': dur,
                }],
            })
        lectures.sort(key=lambda x: x['n'])
        expect = src.get('expect') or {}
        if expect.get('lectures') and len(lectures) != expect['lectures']:
            problems.append(f"讲次数 {len(lectures)} ≠ 基线 {expect['lectures']}")
        total_tracks = sum(len(l['tracks']) for l in lectures)
        if expect.get('tracks') and total_tracks != expect['tracks']:
            problems.append(f"分片数 {total_tracks} ≠ 基线 {expect['tracks']}")
        if lectures and [l['n'] for l in lectures] != list(range(1, len(lectures) + 1)):
            problems.append('讲次号不连续（1..N）')
        for l in lectures:
            for i, t in enumerate(l['tracks'], 1):
                t['i'] = i
        return lectures, problems

    dirs = sorted(d for d in os.listdir(base_dir)
                  if os.path.isdir(os.path.join(base_dir, d)) and re.match(r'^\d{2}_', d))
    for d in dirs:
        folder_no = int(d[:2])
        # titles_txt 源可能有 m4a（Notion 抓的多格式）；ID3 源一律 mp3
        files = sorted(glob.glob(os.path.join(base_dir, d, '*.mp3')))
        if titles is not None:
            files = sorted(glob.glob(os.path.join(base_dir, d, '*.mp3'))
                           + glob.glob(os.path.join(base_dir, d, '*.m4a')))
        if not files:
            continue
        tracks = []
        for f in files:
            if titles is not None:
                n, title = rule_titles_txt(folder_no, titles, src.get('speaker'))
                if n is None:
                    problems.append(f'{d}：标题表缺讲次号 {folder_no}')
                    continue
            else:
                n, title = rule_id3_bokan(read_id3_title(f), src.get('speaker'))
            tracks.append({
                'n': n,
                'title': title,
                'path': os.path.relpath(f, base_dir).replace('\\', '/'),
                'bytes': os.path.getsize(f),
                'durationSec': probe_duration(f),
            })
        nums = {t['n'] for t in tracks}
        if len(nums) != 1 or None in nums:
            problems.append(f'{d}：讲次号不一致或缺失 {nums}')
            continue
        # titles_txt 规则每讲单文件（expect.lectures==expect.tracks），标题自带「（一）（二）」
        # 这类讲次编号，是不同讲次不是分片标记 → 不做 _strip_part 归约（否则 4-6 讲全成「亚伯拉罕与儿子」）
        if titles is not None:
            bases = {t['title'] for t in tracks}
        else:
            bases = {_strip_part(t['title']) for t in tracks}
        if len(bases) != 1:
            problems.append(f'{d}：分片归约标题不一致 {sorted(bases)}')
        n = nums.pop()
        lectures.append({
            'n': n,
            'title': sorted(bases, key=len)[0] if bases else d,
            'group': group_of(src.get('groups'), n),
            'durationSec': sum(t['durationSec'] or 0 for t in tracks) or None,
            'tracks': [{k: t[k] for k in ('title', 'path', 'bytes', 'durationSec')} for t in tracks],
        })

    lectures.sort(key=lambda x: x['n'])

    expect = src.get('expect') or {}
    if expect.get('lectures') and len(lectures) != expect['lectures']:
        problems.append(f"讲次数 {len(lectures)} ≠ 基线 {expect['lectures']}")
    total_tracks = sum(len(l['tracks']) for l in lectures)
    if expect.get('tracks') and total_tracks != expect['tracks']:
        problems.append(f"分片数 {total_tracks} ≠ 基线 {expect['tracks']}")
    if lectures and [l['n'] for l in lectures] != list(range(1, len(lectures) + 1)):
        problems.append('讲次号不连续（1..N）')

    for l in lectures:   # 分片编号即数组顺序（前端按「第一段/第二段」展示）
        for i, t in enumerate(l['tracks'], 1):
            t['i'] = i
    return lectures, problems


def main():
    ap = argparse.ArgumentParser(description='导出听书元数据到 data/audio/')
    ap.add_argument('--check', action='store_true', help='只打印讲次表，不写盘')
    ap.add_argument('--id', action='append', help='只导指定合集 id（可重复）')
    args = ap.parse_args()

    wanted = set(args.id or [])
    if wanted:
        unknown = wanted - {s['id'] for s in SOURCES}
        if unknown:
            sys.exit(f"--id 里的合集不存在：{', '.join(sorted(unknown))}\n"
                     f"可用：{', '.join(s['id'] for s in SOURCES)}")
    all_ok = True
    index = {'collections': []}

    for src in SOURCES:
        if wanted and src['id'] not in wanted:
            continue
        lectures, problems = build_collection(src)
        total_tracks = sum(len(l['tracks']) for l in lectures)
        total_dur = sum(l['durationSec'] or 0 for l in lectures)

        print(f"\n=== {src['id']} · {src['name']}：{len(lectures)} 讲 / {total_tracks} 分片 / {total_dur / 3600:.1f} 小时")
        for l in lectures:
            dur = f"{round((l['durationSec'] or 0) / 60):>3}分" if l['durationSec'] else '  ?  '
            print(f"  {l['n']:>2}  {l['title']:<32} {len(l['tracks'])}段 {dur}")
        if problems:
            all_ok = False
            print('\n  ✗ 自检失败：')
            for p in problems:
                print('    -', p)

        index['collections'].append({
            'id': src['id'],
            'name': src['name'],
            'speaker': src.get('speaker'),
            'lectures': len(lectures),
            'tracks': total_tracks,
            'durationSec': total_dur or None,
            'groups': src.get('groups') or [],
        })

        if not args.check:
            os.makedirs(OUT_DIR, exist_ok=True)
            payload = {
                'id': src['id'],
                'name': src['name'],
                'speaker': src.get('speaker'),
                'baseUrl': src['base'] + src['prefix'],
                'groups': src.get('groups') or [],
                'lectures': lectures,
            }
            path = os.path.join(OUT_DIR, f"{src['id']}.json")
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(payload, f, ensure_ascii=False, separators=(',', ':'))
            print(f"  -> {os.path.relpath(path, ROOT)}")

    if args.check:
        print('\n（--check：未写盘）')
        return 0 if all_ok else 1

    path = os.path.join(OUT_DIR, 'index.json')
    # --id 只导部分合集时必须与旧索引合并，否则另一个合集会从索引里消失
    # （抽屉左栏 / 首页检索 / APK 数据清单全部丢它）。与 export-spiritual.py 同款做法。
    if args.id:
        prev = {}
        try:
            with open(path, encoding='utf-8') as f:
                prev = {c['id']: c for c in (json.load(f).get('collections') or [])}
        except Exception:
            prev = {}   # 索引不存在/损坏：按全量写（首次导出场景）
        merged = dict(prev)
        for c in index['collections']:
            merged[c['id']] = c
        order = [s['id'] for s in SOURCES]
        index['collections'] = sorted(
            merged.values(), key=lambda c: order.index(c['id']) if c['id'] in order else len(order))
        kept = [c['id'] for c in index['collections'] if c['id'] not in {s['id'] for s in SOURCES if not wanted or s['id'] in wanted}]
        if kept:
            print(f"  （索引保留未参与本次导出的合集：{', '.join(kept)}）")

    with open(path, 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    print(f"\n-> {os.path.relpath(path, ROOT)}")
    return 0 if all_ok else 1


if __name__ == '__main__':
    sys.exit(main())
