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
