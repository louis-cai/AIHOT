#!/usr/bin/env python3
"""V2EX 周更栏目候选池生成器 —— 只读 Indie Radar 自己的公开 feed。

用法（SITE_URL 与站点读同一个环境变量，没有单独一份域名）:
    SITE_URL=https://indieradar.cc python3 v2ex_column_gen.py      # 近 7 天候选池
    SITE_URL=https://indieradar.cc python3 v2ex_column_gen.py --days 7
输出: 15 条候选（标题 / 一句摘要 / 站内永久链接），按时间倒序，stdout。
不抓取第三方站点，不写任何外部服务。
"""
import argparse
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

KEEP_CATS = ("新产品", "开源神器")


def site_url() -> str:
    """The site's own address, read from the same SITE_URL the site is deployed with."""
    url = os.environ.get("SITE_URL", "").strip().rstrip("/")
    if not url:
        print("SITE_URL is not set: export the same SITE_URL the site runs with", file=sys.stderr)
        raise SystemExit(2)
    return url


def fetch(url: str, ua: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": ua})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read()


def parse_date(s: str):
    for fmt in ("%a, %d %b %Y %H:%M:%S %Z", "%a, %d %b %Y %H:%M:%S %z"):
        try:
            d = datetime.strptime(s.strip(), fmt)
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def one_line(desc: str, limit: int = 90) -> str:
    text = re.sub(r"<[^>]+>", "", desc or "")
    text = re.sub(r"【[^】]*】", "", text)
    text = re.sub(r"🔗.*$", "", text, flags=re.S)
    text = re.sub(r"via Indie Radar.*$", "", text, flags=re.S)
    text = re.sub(r"\s+", " ", text).strip()
    cut = re.split(r"[。！？]", text)[0]
    return (cut or text)[:limit]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--out", default="20")
    args = ap.parse_args()

    base = site_url()
    try:
        root = ET.fromstring(fetch(f"{base}/feed.xml", f"IndieRadar-growth/1.0 (+{base})"))
    except Exception as e:  # network / parse failure must be loud
        print(f"FEED FAILED: {e}", file=sys.stderr)
        return 2

    rows = []
    for it in root.findall(".//item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        cats = [c.text or "" for c in it.findall("category")]
        dt = parse_date(it.findtext("pubDate") or "")
        if not (title and link and dt):
            continue
        if not any(c in KEEP_CATS for c in cats):
            continue
        rows.append((dt, title, link, cats, one_line(it.findtext("description") or "")))

    if not rows:
        print("NO ITEMS IN FEED", file=sys.stderr)
        return 3

    rows.sort(key=lambda r: r[0], reverse=True)
    newest = rows[0][0]
    cutoff = newest - timedelta(days=args.days)
    week = [r for r in rows if r[0] >= cutoff]

    print(f"# 候选池 {newest - timedelta(days=args.days):%m-%d} ~ {newest:%m-%d}  共 {len(week)} 条（feed 总计 {len(rows)} 条可用）")
    print("# 用法：划掉 5 条留 10 条，其余照抄进 V2EX 正文\n")
    for i, (dt, title, link, cats, summ) in enumerate(week[: int(args.out)], 1):
        print(f"{i}. [{dt:%m-%d} {('/'.join(cats))}] {title}")
        print(f"   {summ}")
        print(f"   {link}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
