#!/usr/bin/env python3
"""把 APK 发布到 OSS，供 App 内更新（update.js）读取。

背景（2026-12-15）：
  APK 原先只在 GitHub Releases。国内网络下 github.com 直连基本不通，更新走
  gh-proxy / ghproxy.net 镜像，实测 0.3MB/s 且经常截断 —— 用户升级很慢。
  参照 ../hymn-app 的做法改走 OSS（与听书音频共用 szkjweb 桶，杭州，public-read）：
    - 清单 {PREFIX}bible-study.json   小文件，Cache-Control: no-cache，检查更新只读它
    - 包   {PREFIX}bible-study-v{ver}.bin  版本化对象名 + 一年缓存，各版互不覆盖
  ⚠ 对象名必须是 .bin：阿里云 OSS 默认域名禁止分发 APK（400 ApkDownloadForbidden，
    要 CNAME 才解），改扩展名即可；App 下载到本地时再命名成 .apk。
  ⚠ 先传包、后传清单：反过来的话清单一上线包还没到，用户点了就 404。

用法：
  python scripts/publish-apk.py --file path/to/app-debug.apk   # 本地文件
  python scripts/publish-apk.py                                # 从滚动 release 拉最新 APK
  python scripts/publish-apk.py --check                        # 只打印计划，不写 OSS

凭据走环境变量（或 .env.oss，不入库）：
  OSS_BUCKET=szkjweb  OSS_REGION=oss-cn-hangzhou
  OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET
依赖：pip install oss2
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAG = 'bible-study-main'

# 对外契约：客户端 update.js 里的 OSS_MANIFEST 指向同一串，改名即断链
PREFIX = 'jsd7k2pqxe/'          # 与听书音频前缀（u8jw85vqqv/）不同的随机前缀
BUCKET = 'szkjweb'
REGION = 'oss-cn-hangzhou'
BASE = f'https://{BUCKET}.{REGION}.aliyuncs.com/'


def load_dotenv(path):
    try:
        with open(path, encoding='utf-8') as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith('#') or '=' not in s:
                    continue
                k, v = s.split('=', 1)
                k, v = k.strip(), v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except FileNotFoundError:
        pass


def human(n):
    return f'{n / 1024 / 1024:.1f} MB' if n >= 1024 ** 2 else f'{max(1, n // 1024)} KB'


def version_of(apk):
    """版本真相源：package.json（与 APK 内 manifest.json 由 CI 同步重写）"""
    with open(os.path.join(ROOT, 'package.json'), encoding='utf-8') as f:
        return re.sub(r'^v', '', str(json.load(f)['version']))


def fetch_release_apk(dest_dir):
    """从滚动 release 拉最新 APK（需要已登录的 gh）"""
    r = subprocess.run(
        ['gh', 'release', 'download', TAG, '--pattern', '*.apk', '--dir', dest_dir, '--clobber'],
        cwd=ROOT, shell=(os.name == 'nt'),
    )
    if r.returncode != 0:
        sys.exit('\n✗ gh release download 失败（需要已登录的 gh）\n')
    files = [f for f in os.listdir(dest_dir) if f.lower().endswith('.apk')]
    if len(files) != 1:
        sys.exit(f'\n✗ 期望正好 1 个 apk，实际 {len(files)} 个：{files}\n')
    return os.path.join(dest_dir, files[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true', help='只打印计划，不写 OSS')
    ap.add_argument('--file', help='指定本地 APK（默认从滚动 release 拉最新）')
    args = ap.parse_args()

    os.chdir(ROOT)
    load_dotenv(os.path.join(ROOT, '.env.oss'))

    bucket_name = os.environ.get('OSS_BUCKET', BUCKET)
    region = os.environ.get('OSS_REGION', REGION)
    # 客户端 update.js 的 OSS 地址写死，改 bucket/region 就会「传到这里、查那里」
    if (bucket_name, region) != (BUCKET, REGION):
        sys.exit(f'\n✗ OSS_BUCKET/OSS_REGION 已写死在客户端（{BUCKET} / {REGION}），不可覆盖\n')
    base = f'https://{bucket_name}.{region}.aliyuncs.com/'

    tmp = None
    try:
        if args.file:
            apk = os.path.abspath(args.file)
        else:
            tmp = tempfile.mkdtemp(prefix='bible-apk-')
            apk = fetch_release_apk(tmp)
        if not os.path.isfile(apk):
            sys.exit(f'\n✗ 找不到 APK：{apk}\n')
        publish(args, apk, bucket_name, region, base)
    finally:
        if tmp:
            import shutil
            shutil.rmtree(tmp, ignore_errors=True)


def publish(args, apk, bucket_name, region, base):
    version = version_of(apk)
    size = os.path.getsize(apk)
    with open(apk, 'rb') as f:
        sha256 = hashlib.sha256(f.read()).hexdigest()

    bin_key = f'{PREFIX}bible-study-v{version}.bin'
    manifest_key = f'{PREFIX}bible-study.json'
    manifest = {
        'version': version,
        'key': bin_key,
        'bytes': size,
        'sha256': sha256,
        'publishedAt': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z'),
    }

    print(f'\nAPK    {os.path.basename(apk)}  {human(size)}  v{version}')
    print(f'sha256 {sha256}')
    print(f'对象   {bin_key}')
    print(f'清单   {manifest_key}\n')
    print(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')

    if args.check:
        print('（--check 干跑，未写入 OSS）')
        return

    try:
        import oss2
    except ImportError:
        sys.exit('✗ 缺少依赖：pip install oss2\n')
    ak = os.environ.get('OSS_ACCESS_KEY_ID', '')
    sk = os.environ.get('OSS_ACCESS_KEY_SECRET', '')
    if not ak or not sk:
        sys.exit('✗ 缺少 OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET（.env.oss 或环境变量）\n')
    # endpoint 只给 region 主机（oss2 自分拼 bucket.xxx），传完整 bucket 域名会被再拼一次
    bucket = oss2.Bucket(oss2.Auth(ak, sk), f'https://{region}.aliyuncs.com', bucket_name)

    # 先传包、后传清单（顺序不可换，见文件头）
    bucket.put_object_from_file(
        bin_key, apk,
        headers={
            # 中性 MIME：OSS 默认域名对 APK 分发直接 400，扩展名与 Content-Type 都别写 apk
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000',
        },
    )
    print(f'✓ 已上传 {bin_key}')
    bucket.put_object(
        manifest_key, json.dumps(manifest, indent=2, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'Cache-Control': 'no-cache'},
    )
    print(f'✓ 已上传 {manifest_key}')

    # 公网自检：两个对象都能 HEAD 到（只取头部，不下整包）
    for key in (manifest_key, bin_key):
        req = urllib.request.Request(f'{base}{key}', method='HEAD')
        with urllib.request.urlopen(req, timeout=20) as res:
            print(f'  {res.status} {key}')
            if res.status != 200:
                sys.exit(f'\n✗ 公网取不到 {key}（HTTP {res.status}）\n')

    print(f'\n✓ 发布完成：App 内「设置 → 检查更新」应能看到 v{version}\n')


if __name__ == '__main__':
    main()
