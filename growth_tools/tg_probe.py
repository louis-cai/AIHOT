#!/usr/bin/env python3
"""TG 投稿入口存活探测器 —— 每周补货 10 个新频道用。

用法:
    python3 tg_probe.py clbfxs iosrxwy haoruanfenxiang      # 查频道
    python3 tg_probe.py --file cands.txt                    # 从文件读，一行一个 handle
    python3 tg_probe.py --file cands.txt --deep             # 额外拉最近帖子里的投稿规则行

判定: https://t.me/<handle> 返回 200 且页面含订阅数或机器人简介 = 存活;
      302 跳 telegram.org = 不存在。只访问 t.me 公开页，不登录、不抓第三方站点。
"""
import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def fetch(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "ignore"), r.geturl()
    except urllib.error.HTTPError as e:
        return e.code, "", url
    except Exception as e:
        return 0, f"ERR {e}", url


def strip(s):
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = re.sub(r"<[^>]+>", "", s)
    return html.unescape(s).strip()


def probe(handle, deep=False):
    st, body, final = fetch(f"https://t.me/{handle}")
    out = {"handle": handle, "http": st}
    if st != 200:
        out["status"] = "DEAD" if st in (302, 404) else f"HTTP{st}"
        return out
    if "telegram.org" in final and "t.me" not in final:
        out["status"] = "DEAD"
        return out
    title = re.search(r'<meta property="og:title" content="([^"]*)"', body)
    desc = re.search(r'<meta property="og:description" content="([^"]*)"', body)
    extra = re.search(r'<div class="tgme_page_extra">([^<]*)</div>', body)
    t = html.unescape(title.group(1)) if title else ""
    d = html.unescape(desc.group(1)) if desc else ""
    out.update({
        "status": "LIVE",
        "kind": "channel" if "subscribers" in (extra.group(1) if extra else "") else "bot/user/group",
        "title": t,
        "subs": html.unescape(extra.group(1)) if extra else "",
        "desc": d[:300],
    })
    if deep:
        st2, b2, _ = fetch(f"https://t.me/s/{handle}")
        if st2 == 200 and "tgme_channel_info" in b2:
            posts = [strip(p) for p in re.findall(r'<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>', b2, re.S)]
            rules = []
            for p in posts:
                for line in p.split("\n"):
                    line = line.strip()
                    if len(line) < 8 or len(line) > 120:
                        continue
                    if re.search(r"投稿|群规|禁止|合作|互推|投稿格式|格式在", line):
                        rules.append(line)
            out["rules"] = list(dict.fromkeys(rules))[:8]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("handles", nargs="*")
    ap.add_argument("--file")
    ap.add_argument("--deep", action="store_true")
    ap.add_argument("--json")
    a = ap.parse_args()
    names = list(a.handles)
    if a.file:
        names += [l.strip() for l in open(a.file) if l.strip() and not l.startswith("#")]
    if not names:
        print("no handles given", file=sys.stderr)
        return 2
    res = []
    for n in names:
        n = n.lstrip("@")
        r = probe(n, a.deep)
        res.append(r)
        print(f"{n:26s} {r['status']:5s} {r.get('subs',''):>10s}  {r.get('title','')[:40]}")
        for rule in r.get("rules", []):
            print(f"      RULE: {rule}")
        time.sleep(1.2)
    live = sum(1 for r in res if r["status"] == "LIVE")
    print(f"\nLIVE {live}/{len(res)}")
    if a.json:
        json.dump(res, open(a.json, "w"), ensure_ascii=False, indent=1)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
