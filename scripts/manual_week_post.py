#!/usr/bin/env python3
"""Send due posts from CHANNEL_POSTS_W1_READY.md to @IndieRadarPro.

Idempotent: state JSON marks sent (date, slot). Schedule:
12-08..12-14, slot1 10:00, slot2 13:00 Asia/Shanghai.
Run by two cron jobs (10:00 and 13:00). Only sends posts whose date == today.
"""
import json, subprocess, sys, datetime, pathlib, re, os

BASE = pathlib.Path("/home/louis/candi-tasks/indie-radar")
MD = BASE / "CHANNEL_POSTS_W1_READY.md"
STATE = BASE / "scripts" / "manual_week_state.json"
TOKEN_FILE = pathlib.Path("/home/louis/.keys/telegram_indie_radar_bot_token")
CHAT = "@IndieRadarPro"

# INDIE_FAKE_DATE=YYYY-MM-DD for testing only
today = os.environ.get("INDIE_FAKE_DATE") or datetime.date.today().isoformat()
d = datetime.date.fromisoformat(today)
start = datetime.date(2026, 12, 8)
end = datetime.date(2026, 12, 14)
if not (start <= d <= end):
    # silent skip: empty stdout = cron delivers nothing
    sys.exit(0)

# which slot: cron fires at 10:00 -> slot 0, 13:00 -> slot 1
hour = int(os.environ.get("INDIE_FAKE_HOUR") or datetime.datetime.now().hour)
slot = 0 if hour < 12 else 1
day_index = (d - start).days  # 0..6
post_num = day_index * 2 + slot  # 0..13

# parse code fences in order
text = MD.read_text(encoding="utf-8")
blocks = re.findall(r"```\n(.*?)```", text, re.S)
blocks = [b.strip() for b in blocks if "🚀" in b]
assert len(blocks) == 14, f"expected 14 blocks, got {len(blocks)}"

state = json.loads(STATE.read_text()) if STATE.exists() else {"sent": []}
key = f"{today}#slot{slot}"
if key in state["sent"]:
    sys.exit(0)  # silent: empty stdout = no cron delivery

token = TOKEN_FILE.read_text().strip()
raw = blocks[post_num]
# Telegram HTML mode: escape &<> then turn *bold* spans into <b>..</b>
# (underscores in tool names like pi_agent_rust stay literal — safe in HTML)
html = raw.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
html = re.sub(r"\*([^*\n]+)\*", r"<b>\1</b>", html)
if __import__("os").environ.get("INDIE_DRY_RUN"):
    print(f"[DRY] would send post#{post_num+1}/14 key={key}")
    print(html)
    sys.exit(0)
r = subprocess.run(
    ["curl", "-s", "-X", "POST",
     f"https://api.telegram.org/bot{token}/sendMessage",
     "-d", f"chat_id={CHAT}", "-d", "parse_mode=HTML",
     "--data-urlencode", f"text={html}"],
    capture_output=True, text=True, timeout=30)
resp = json.loads(r.stdout)
if not resp.get("ok"):
    print(f"[FAIL] telegram error: {resp}")
    sys.exit(1)

msg_id = resp["result"]["message_id"]
state["sent"].append(key)
STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1))
print(f"[OK] {key} post#{post_num+1}/14 sent, tg message_id={msg_id}")
