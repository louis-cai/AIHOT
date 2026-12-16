#!/usr/bin/env python3
"""Send due posts from CHANNEL_POSTS_W1_READY.md to @IndieRadarPro.

Idempotent: state JSON marks sent (date, slot). Schedule:
12-08..12-14, slot1 10:00, slot2 13:00 Asia/Shanghai.
Run by two cron jobs (10:00 and 13:00). Only sends posts whose date == today.

Every post ends with one owned-site footer (/daily + UTM) and carries one inline button to the
same address: the curated tools have no article row on the site, so /daily is the only honest link
and Cloudflare Web Analytics is the only placement signal. Both come from here, not from the
markdown file, so all 14 posts stay consistent. The body goes as JSON because reply_markup must
be an object; as a form field Telegram would read it as a string and reject the request.

Test overrides: INDIE_FAKE_UTC (UTC instant; pair with TZ=UTC to reproduce the host clock),
INDIE_FAKE_DATE / INDIE_FAKE_HOUR (Asia/Shanghai wall clock), INDIE_STATE, INDIE_TOKEN_FILE,
INDIE_DRY_RUN.
"""
import json, subprocess, sys, datetime, pathlib, re, os, tempfile

BASE = pathlib.Path("/home/louis/candi-tasks/indie-radar")
MD = BASE / "CHANNEL_POSTS_W1_READY.md"
STATE = pathlib.Path(os.environ.get("INDIE_STATE") or BASE / "scripts" / "manual_week_state.json")
TOKEN_FILE = pathlib.Path(
    os.environ.get("INDIE_TOKEN_FILE") or "/home/louis/.keys/telegram_indie_radar_bot_token"
)
CHAT = "@IndieRadarPro"
SITE_URL = (os.environ.get("SITE_URL") or "https://indieradar.cc").rstrip("/")
FOOTER_MARK = "📖 更多出海情报"
# Same label as the automatic pipeline's button (packages/backend/src/notify/telegram.ts).
BUTTON_TEXT = "🌐 完整情报与讨论"

START = datetime.date(2026, 12, 8)
END = datetime.date(2026, 12, 14)

# The cron jobs are scheduled in Asia/Shanghai and the host clock is UTC. Reading the host hour put
# the 13:00 run at 05:00 UTC, so it resolved to slot 0, found the 10:00 run's key already written and
# exited silently — slot 2 was dropped for five days. Read the schedule's own clock instead: a fixed
# UTC+8 offset, because Asia/Shanghai has no daylight saving.
SHANGHAI = datetime.timezone(datetime.timedelta(hours=8), "Asia/Shanghai")


def schedule_now():
    """Now on the schedule's clock (Asia/Shanghai), honouring the test overrides."""
    fake_utc = os.environ.get("INDIE_FAKE_UTC")
    fake_date = os.environ.get("INDIE_FAKE_DATE")
    fake_hour = os.environ.get("INDIE_FAKE_HOUR")
    if fake_utc:
        return datetime.datetime.fromisoformat(fake_utc.replace("Z", "+00:00")).astimezone(SHANGHAI)
    if fake_date:
        now = datetime.datetime.combine(
            datetime.date.fromisoformat(fake_date), datetime.time(0), SHANGHAI
        )
    else:
        now = datetime.datetime.now(SHANGHAI)
    return now.replace(hour=int(fake_hour)) if fake_hour else now


def owned_site_url(post_num):
    """The one owned-site address of a post: footer text and inline button both read it here."""
    campaign = f"w1_c{post_num + 1}"
    return f"{SITE_URL}/daily?utm_source=telegram&utm_medium=channel&utm_campaign={campaign}"


def with_owned_site_footer(body, post_num):
    """One owned-site line per post; an earlier copy is dropped so a re-render stays single."""
    host = SITE_URL.split("://", 1)[-1]
    kept = [
        line
        for line in body.splitlines()
        if not (line.startswith(FOOTER_MARK) or host in line)
    ]
    footer = f"{FOOTER_MARK}：{owned_site_url(post_num)}"
    return "\n".join(kept).rstrip() + "\n\n" + footer


def inline_button(post_num):
    return {"inline_keyboard": [[{"text": BUTTON_TEXT, "url": owned_site_url(post_num)}]]}


now = schedule_now()
today = now.date().isoformat()
if not (START <= now.date() <= END):
    # silent skip: empty stdout = cron delivers nothing
    sys.exit(0)

# which slot, on the schedule's clock: 10:00 -> slot 0, 13:00 -> slot 1
slot = 0 if now.hour < 12 else 1
day_index = (now.date() - START).days  # 0..6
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

raw = with_owned_site_footer(blocks[post_num], post_num)
# Telegram HTML mode: escape &<> then turn *bold* spans into <b>..</b>
# (underscores in tool names like pi_agent_rust stay literal — safe in HTML)
html = raw.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
html = re.sub(r"\*([^*\n]+)\*", r"<b>\1</b>", html)
reply_markup = inline_button(post_num)

if os.environ.get("INDIE_DRY_RUN"):
    # Before the token read and the send call: a dry run needs neither.
    print(f"[DRY] would send post#{post_num+1}/14 key={key} shanghai={now.isoformat()} slot={slot}")
    print(html)
    print(f"[DRY] reply_markup={json.dumps(reply_markup, ensure_ascii=False)}")
    sys.exit(0)

token = TOKEN_FILE.read_text().strip()
payload = {"chat_id": CHAT, "text": html, "parse_mode": "HTML", "reply_markup": reply_markup}
# The JSON body holds newlines and unicode, so it travels in a file, not on the command line.
with tempfile.NamedTemporaryFile("w", prefix="manual_week_post_", suffix=".json", encoding="utf-8", delete=False) as body:
    json.dump(payload, body, ensure_ascii=False)
    body_path = body.name
try:
    r = subprocess.run(
        ["curl", "-s", "-X", "POST", "-H", "Content-Type: application/json",
         "--data-binary", f"@{body_path}",
         f"https://api.telegram.org/bot{token}/sendMessage"],
        capture_output=True, text=True, timeout=30)
finally:
    pathlib.Path(body_path).unlink(missing_ok=True)
resp = json.loads(r.stdout)
if not resp.get("ok"):
    print(f"[FAIL] telegram error: {resp}")
    sys.exit(1)

msg_id = resp["result"]["message_id"]
state["sent"].append(key)
STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1))
print(f"[OK] {key} post#{post_num+1}/14 sent, tg message_id={msg_id}")