# Indie Radar · 增长基线台账

每天由 Hacker 的订阅快照任务追加；本文件只记录人工投放事件与检查点。

## 投放记录

| 日期 | 动作 | 位置 | 基线订阅 | 72h 检查 | 结果 |
|---|---|---|---|---|---|
| 2026-11-17 | V2EX 周更栏目第 1 期《一周 391 条新项目，我留下这 10 条》 | https://www.v2ex.com/t/1257638 | 185 | 2026-11-20 | 待填（**漏斗风险：帖内唯一链接指向站点，站点仅有页脚 28px 图标跳 TG，实测无 /tg 计数端点 → 预期净增下调至 0–5**） |
| 2026-11-17 | @Narutopd_bot 回复：转投 @kjshdaf35498bot | TG @kjshdaf35498bot | 185 | — | **门禁未达：要求 >300 订阅，现 185 → 挂起至 300** |

## 历史对照（实测，非估计）

- 2026-09 V2EX t/1249717（创造节点）：单帖 +36 订阅
- 2026-10-22 APP喵 16.9 万刊出：+70 左右
- 2026-10-30 秀儿 9 万刊出：76 → 144
- 2026-11-02 → 11-14：144 → 178，零推广底噪 2.8 人/天
- 2026-11-14 → 11-17：178 → 185，底噪 2.3 人/天

## 里程碑门禁（到点自动提醒，Louis 不用记）

| 门槛 | 解锁动作 | 当前 | 状态 |
|---|---|---|---|
| **300 订阅** | 向 @kjshdaf35498bot 发频道链接投稿（条件：公开频道 / >300 订阅 / 运营 >240h / 持续更新 / 无 NSFW） | 185 | 挂起 |
| 1,000 订阅 | Telegram Ads 分成 50%、Telega.io 挂牌、赞助可谈 | 185 | 未到 |

300 触发方式：Hacker 的每日快照脚本在订阅数首次 ≥300 时，向本频道推送一次提醒（幂等，只发一次）。

## 检查规则

1. 投放后 72 小时记一次：V2EX 回复数、浏览、订阅净增。
2. 单帖净增 <10 → 栏目形态有问题，下一期换标题钩子（不是换内容）。
3. 单帖净增 15–40 → 维持；>40 → 把频率从每周 1 期提到每周 2 期。
4. 目标线不变：1,000 订阅。月净增 <120 触发改打法。

## 域名资产：indieradar.cc（2026-11-17 上线）

- 归属：Louis 已在 Cloudflare 注册（同账号），NS = aaden/miki.ns.cloudflare.com，注册与续费同价 **$8.00/年**。
- 现状（2026-11-17 14:45 CST 正式翻转）：**`indieradar.cc` 是主域**，站点直接跑在新域上；旧域 `radar.everythingisok.top` 反向 301 到新域，路径与查询串逐字节保留，保留期 2 年。
- 入口：Cloudflare 隧道两条 public hostname（apex + www）→ `localhost:3000`（PM2 `indie-radar-web`）。
- SEO 字段：canonical / og:url / sitemap（1341 个 loc）/ RSS / robots 的 Sitemap 行全部只出现 `indieradar.cc`，旧域出现次数 0。
- 应用侧改动：`SITE_URL=https://indieradar.cc`；`site/site.ts` 默认域名改为新域；`seo.ts` 删掉旧域兜底；新增 host-redirect 中间件（旧域与 www → 301）。提交 `82b5396`。
- 验收（2026-11-17 Candi 独立复跑）：`.cc` 200 ✓、canonical+og 新域 ✓、feed 旧域 0 次 ✓、sitemap 旧域 0 次且 1341 loc ✓、robots Sitemap 行新域 ✓、旧域带 `?page=2&utm_source=flip` → 301 原样 ✓、`/daily` 跟随 200 ✓、www → 301 ✓、`.cc` 的 `/tg?src=` → 302 且 CSV 落行 ✓。
- 回滚：`.env` 里把 `SITE_URL` 改回 `https://radar.everythingisok.top`，`npm run build -w @aihot/web`，`pm2 restart indie-radar-web indie-radar-api`；隧道里删掉 `indieradar.cc` / `www` 两条 hostname。旧域 DNS 与隧道一直没动，回滚不会丢入口。
- 遗留（不影响使用）：`notify/x.ts`、`selected.ts`、`discord.ts`、`query-bot.ts` 里仍写死旧域名，靠 301 兜住；下次顺手清。
- 死亡资产：Pages 项目 `indieradar-cc` 那一版「.cc → 旧域」方案已废弃并删除。

## 2026-12-06 手动试跑周：自动推送闸门关闭（NOTIFY_LIVE=0）

- 决策：Louis 12-06 拍板「1」= 暂停自动管线 7 天，人工按 `CHANNEL_POSTS_W1_READY.md` 发 14 条（12-08 ~ 12-14）。
- 改动：`ecosystem.config.cjs` 中 `indie-radar-worker` 与 `indie-radar-api` 的 `env.NOTIFY_LIVE` 由 `"1"` 改为 `"0"`。
- 生效方式：`pm2 startOrReload ecosystem.config.cjs --update-env`（注意：`pm2 restart <name>` 不会重读配置文件，环境变量保持旧值；已实测踩坑）。
- 实测核验：PID 2694620（api）、PID 2694711（worker）`/proc/<pid>/environ` 均为 `NOTIFY_LIVE=0`；`https://indieradar.cc/` 200、`/api/health` 200。
- 效果：每次外发前 `liveSendAllowed()` 返回 false，所有发送被拒并打一行 stderr；`deliveries` 记为 `skipped`，不占 150 分钟冷却，不影响手动发帖。
- 站内采集/打分/入库不受影响，只有「发到频道」这一步被关闭。
- **回滚（12-15 必须执行）**：把 `ecosystem.config.cjs` 两处改回 `"1"`，再跑 `pm2 startOrReload ecosystem.config.cjs --update-env`，然后 `pm2 pid` + `/proc/<pid>/environ` 复核为 `1`。
- 试跑结束后的复盘口径：对比 12-08~12-14 手动 14 条的首日浏览中位，与 12-01~12-07 自动推送的基线（首日浏览中位 44、覆达率 16-20%）比对。

## 2026-12-06 自动发帖架构：两级自动化（NOTIFY_LIVE=0 + 专用脚本 Cron）

**误区纠正**：Louis "肯定是你自动跑呀" — 对，但分两层：
- 层 1：旧评分管线（NOTIFY_LIVE）已关闭（NOTIFY_LIVE=0），不再按分数自动选题推送。
- 层 2：新「手动试跑周」14 条定稿内容，由 **两个专用 Cron（no_agent=true）** 在 12-08~12-14 每天 10:00/13:00 精准投递，完全自动化，无人工复制粘贴。

### 脚本与 Cron
- 脚本：`scripts/manual_week_post.py`（同步复制到 `~/.hermes/scripts/`，实体文件，`chmod +x`）
- Cron `indie-w1-slot1` (9b669b6d02ef)：`0 10 8-14 12 *` TZ=Asia/Shanghai，repeat=7，no_agent，deliver 到本线程
- Cron `indie-w1-slot2` (37dcc9f8ec88)：`0 13 8-14 12 *` TZ=Asia/Shanghai，repeat=7，no_agent，deliver 到本线程
- 恢复 Cron `indie-radar-restore-auto-push` (3e48e3edc7cf)：deliver 已修正为本线程

### 关键机制
1. **日期窗口**：脚本内嵌 12-08~12-14，窗口外静默退出（空 stdout → cron 不投递），repeat=7 自动过期无垃圾。
2. **幂等**：state JSON `scripts/manual_week_state.json` 记录 `YYYY-MM-DD#slot{0|1}`，重复触发静默跳过。
3. **HTML 模式**：Telegram `parse_mode=HTML`，`*标题*`/`*速评*` → `<b>`，下划线（pi_agent_rust 等）在 HTML 下字面显示，不破坏解析。
4. **Bot Token**：`/home/louis/.keys/telegram_indie_radar_bot_token`（getMe ok，bot=Indie_RadarBot）
5. **投递确认**：成功输出 `[OK] post#N/14 key=... tg message_id=...` 送达本线程；失败输出 `[FAIL] ...` 送达。

### 回滚/清理（12-15 由恢复 Cron 执行）
1. `ecosystem.config.cjs` NOTIFY_LIVE: "0" → "1" + `pm2 startOrReload --update-env` + 核验 `/proc/<pid>/environ`
2. 站点健康 `https://indieradar.cc/` 200
3. 统计 12-08~12-14 首日浏览中位（age_hours 最接近 24 且 |age-24|<=12，一帖一样本）vs 12-01~12-07 基线，报涨跌
4. 记录 GROWTH_LOG、git commit
5. **删除两个发帖 Cron**（9b669b6d02ef, 37dcc9f8ec88）防止后续空转

### 当前状态
- NOTIFY_LIVE=0 ✓（旧管线关）
- 两个发帖 Cron 已调度（12-08 首发）✓
- 14 条内容定稿 `CHANNEL_POSTS_W1_READY.md`（全 Agent 生态/MCP/多 Agent 编排，符合热点 +30% 策略）✓

### 2026-12-13 修复与决策（Candi 记录）
1. **根因 1（缺站点链接）**：14 条策划帖文案标注「详情页链接已去除」，连本站地址一并缺失。修复提交 `38e4468`：发送脚本统一追加 `📖 更多出海情报：https://indieradar.cc/daily?utm_source=telegram&utm_medium=channel&utm_campaign=w1_c<N>`。12-13 10:00 帖（#233）已验证带链接。
2. **根因 2（漏发 5 天）**：脚本用服务器 UTC 时钟判场次，13:00 北京时间 = 05:00 UTC，被判成 10:00 场后幂等跳过。同一提交改为按北京时间（UTC+8 固定偏移）判场次并加单测（9 绿）。
3. **Louis 2026-12-13 决策**：已发的 5 条旧帖（#228–#232）不补链接；漏发的 5 条内容（第 2/4/6/8/10）不补发。试跑周按计划 12-14 收尾，剩余第 13/14 条 12-14 10:00 与 13:00 正常发送，12-15 由恢复 Cron 开自动推送并删两个发帖 Cron。
4. **仓库**：已推 fork `louis-cai/AIHOT`（76 提交，HEAD `38e4468`）。上游 440 提交试合并完成于独立分支（已删除）：52 文件冲突，估算 39 工程小时，未合入 `main`，线上库与进程未触碰。

## 2026-12-15 自动推送闸门已恢复（NOTIFY_LIVE=1）

- 执行时间：2026-12-15 08:30 UTC（16:30 Asia/Shanghai），恢复 Cron `indie-radar-restore-auto-push`
- 改动：`ecosystem.config.cjs` 两处 `NOTIFY_LIVE` 由 `"0"` 改为 `"1"`（indie-radar-worker、indie-radar-api）
- 执行：`pm2 startOrReload ecosystem.config.cjs --update-env`（前台命令 120s 超时，但重启已完成；worker kill_timeout 210s）
- 进程（`pm2 jlist` 实测）：indie-radar-worker PID 957251（restart 28）、indie-radar-api PID 954450（restart 29）、indie-radar-web PID 954462、indie-radar-tg-bot PID 954479，全部 online
- 环境变量核验（python3 直读 `/proc/<pid>/environ`，逐进程）：
  - worker 957251 及其子进程 957310 / 957311 / 957322 / 957334：全部 `NOTIFY_LIVE=1`
  - api 954450 及其子进程 954513 / 954514 / 954525 / 954537：全部 `NOTIFY_LIVE=1`
  - web 954462 与 tg-bot 954479：environ 中无 `NOTIFY_LIVE`（这两个进程不发送通知，配置中也没有该变量）
- 站点核验：`curl -s -o /dev/null -w '%{http_code}' https://indieradar.cc/` = 200；`www.indieradar.cc` = 301
- 发帖 Cron 清理：`indie-w1-slot1`、`indie-w1-slot2` 已不在 `hermes cron list` 中（已按 12-13 决策收尾，不再空转）

### 试跑周数据（12-08~12-14 手动选题）vs 基线（12-01~12-07 自动推送）

口径：`data/posts.csv`，每帖取 `age_hours` 最接近 24 且 `|age_hours-24| <= 12` 的唯一样本，按 Asia/Shanghai 发帖日归组，取每日中位。

| 日期 | 样本 | 首日浏览 | 每日中位 |
| --- | --- | --- | --- |
| 12-08 | 1/1 | 36 | 36 |
| 12-09 | 1/1 | 31 | 31 |
| 12-10 | 1/1 | 29 | 29 |
| 12-11 | 1/1 | 36 | 36 |
| 12-12 | 1/1 | 32 | 32 |
| 12-13 | 2/2 | 29, 47 | 38 |
| 12-14 | 1/2 | 31 | 31 |
| 12-01~12-05（基线，每日 4 条） | 4/4 每天 | — | 39.5 / 45 / 51.5 / 44 / 43 |
| 12-06、12-07（基线） | 0/0 | — | - |

- 试跑周每日中位的中位：**32**（7/7 天有样本）；基线每日中位的中位：**44**（5/7 天有样本，12-06/12-07 无样本）
- 涨跌：**(32 - 44) / 44 = -27.3%**
- 覆达率（`python3 -m growth_tracker reach`，同口径）：试跑周 7 日中位 **11.4%** 对基线段中位 **16.7%**
- 样本量差异（必须读）：试跑周每日 1-2 条（state 记录送达 9 条，8 条有 24h 样本），基线每日 4 条；试跑周 8 条样本中 7 条取自 13.8h（早 10.2h），基线 20 条样本中 9 条取自 26-34h（偏老偏高）。样本量与取样年龄差两项都让基线的数字偏高，**-27.3% 不能直接归因为"手动选题更差"**。
