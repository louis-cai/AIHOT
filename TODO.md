# Indie Radar 项目主线 TODO List

> 目标：打造专为出海开发者与独立黑客服务的高信噪比情报站，跑通 Telegram/Discord/Reddit 多端闭环与商业变现。

---

## 阶段一：基建与防控闭环（已完成 100%）
- [x] **数据流与模型重构**：接入 13 个一手海外出海信源，重写 5 轴打分 prompt，完成 6 大专区分类与数据迁移。
- [x] **前端极客风改造**：重构为 Linear/Raycast 电光靛蓝配色，下线 Changelog 模块，编译全新矢量「出海日报」字标。
- [x] **多端矩阵接通**：Telegram 频道 (`@IndieRadarPro`)、Discord 实时镜像 Webhook、Reddit (`r/IndieRadar`) 全部就绪。
- [x] **推送稳定性根治**：修复 Prepared Statement 双 SQL 错误，剔除 7 条重复推送历史消息，确立原子防重与夜间静默。
- [x] **工程防线固化**：创建 `kanban-pipeline-ops` 技能与 `create_pipeline.py`，代码变更强制走 `hacker -> vps-judge -> deploy`。

---

## 阶段二：冷启动与公域截流（进行中）
- [x] **V2EX 创造节点发帖**：合规致敬开源底座，分享二开实录与防打扰规则 ([v2ex.com/t/1248035](https://www.v2ex.com/t/1248035))。
- [x] **NodeSeek 首发帖落地**：在 Dev 节点发布 0 外链技术折腾贴 ([post-983302-1](https://www.nodeseek.com/post-983302-1))，首波转化 3 位高质量订阅。
- [x] **大频道投稿借流**：精选 `ps2-web-recomp` 投稿至 Newlearner 官方审核 Bot (`@newlearner_pm_bot`)。
- [x] **极客分享大频道投稿**：投稿至 Geekshare 官方审核 Bot (`@Geekshare_bot` · 6.5万粉)。
- [x] **Widget频道与乐趣频道投稿**：精选 Vonode 投稿至 `@WidgetPlusBot` (10.4万粉)；按官方规范精简版投稿 Cloudflare 成果至 `@kejiqubot` (3.66万粉)。
- [x] **小众软件发现频道自荐**：按官方 7 段式模板在 meta.appinn.net 发布，过审后全网五端（@AppinnFeed、官网、公众号等）自动同步。
- [x] **阮一峰《科技爱好者周刊》自荐**：成功提交 Issue 至 ruanyf/weekly (`https://github.com/ruanyf/weekly/issues/12393`)，等待周五排期挑选。
- [x] **中国独立开发者项目列表收录 PR**：向 1c7/chinese-independent-developer (2.4万星) 成功提交 PR #1572，作者 1c7 已审核通过并正式 MERGED 合并进主版面 README 顶部最新收录区！
- [x] **X (Twitter) 官方首发推文**：中英双语自荐推文已发出，确立官方背书阵地。
- [x] **X 双号自动化分发管道上线**：
  - 看板流水线交付 `x.ts` + `x-author.ts`（作者 X 账号追溯与置信度门禁），中文作者走个人号 `louis__cai` 第一人称点评、海外项目走品牌号 `@IndieRadarPro` 英文雷达播报；
  - 接入 Buffer 官方企业级白名单 GraphQL API (`api.buffer.com`)，彻底规避 X API v2 402 Paywall 与封号风险；
  - **双号严格互斥硬锁**：任何项目有且仅有一个账号发送，数据库级排他校验 (`SELECT 1 FROM deliveries WHERE subject_id = ... AND target_key IN ('x-personal-content', 'x-brand-content')`)；中文高分项目个人主号发过后品牌号终生不发，绝不重复 @ 作者；
  - 经 Kanban 三阶流水线 (`t_5767ebd9` -> `t_c0b016ab` -> `t_63be5a87`，以及 `t_ba7805f4` -> `t_4016307d` -> `t_2360e9aa`) 严格测试与审判上线，12/12 单元与冒烟测试全绿通过。
- [x] **Telegram 讨论群与评论区**：已关联「Indie Radar 讨论群」，机器人设为管理员；并修复因自定义 inline button 抑制原生评论按钮的官方 API 冲突（commit `4930284`，移除 inline keyboard，正文嵌入直达链接，彻底恢复「Leave a comment」原生评论互动）。
- [x] **TGStat 全球收录**：`@tg_analytics_bot` 已入驻管理员，开启全球数据档案。
- [x] **Reddit 每日英文日报上线**：Cron `d457ce61ac13` 每天 21:30 (13:30 UTC) 自动抓取 Top 3 优质项目生成长文，调度 Merrick 发布至 `r/IndieRadar` 并自动 Approve 置顶。
- [x] **GitHub 每日同步归档上线**：Cron `acc998ac755a` 每天 22:00 (14:00 UTC) 自动归档同步至 `louis-cai/daily-indie-radar`。

---

## 阶段三：长青被动流量构建（执行中）
- [x] **全站社区矩阵与导流闭环上线**：
  - 在 `site/site.ts` 注入 Telegram、Discord、Reddit、GitHub 官方社区配置；
  - 桌面端侧边栏（Sidebar）底部嵌入「关注我们」矩阵图标；
  - 移动端「我的」（`/more`）新增「关注与社区」入口，关于页（`/about`）新增官方社区卡片；
  - 经看板流水线 (`t_15893a1e` -> `t_068cb587` -> `t_31faed0c`) 部署上线并实测 HTTP 200。
- [x] **用户 Feedback 实时推送至 Discord 闭环**：
  - 交付 `packages/backend/src/notify/feedback-discord.ts`，用户在 `/feedback` 提交内容秒级生成电光紫 Embed 卡片；
  - 实时投递到 Discord 专属频道 `1561955776686333992`（带反馈内容、用户邮箱、来源 URL 与时间戳）；
  - 经看板流水线 (`t_8df58515` -> `t_c47c26e5` -> `t_f4304b90`) 部署上线，并已通过生产真实端到端提交探针核实。
- [x] **GitHub 每日同步仓库上线**：https://github.com/louis-cai/daily-indie-radar
- [x] **awesome-indie-hacker-tools 收录 PR**：向出海顶流工具仓库 iAmCorey/awesome-indie-hacker-tools 成功提交收录 PR #243 (`https://github.com/iAmCorey/awesome-indie-hacker-tools/pull/243`)。
- [x] **Awesome-independent-tools 收录 PR**：向出海独立工具榜单仓库 yaolifeng0629/Awesome-independent-tools (2.4k+ stars) 成功提交收录 PR #176 (`https://github.com/yaolifeng0629/Awesome-independent-tools/pull/176`)，在「信息渠道」板块推荐 Indie Radar。
- [x] **V2EX 创造节点新帖自荐**：成功发布《做独立开发最烦二手营销号，我用 pgvector + 5 轴打分搭了个出海情报站》（`https://www.v2ex.com/t/1249717`），带全站社群闭环，订阅数从 30 跃升至 36+ 人。
- [x] **TG 站内借流台账建立与执行**：
  - 维护 `/home/louis/candi-tasks/indie-radar/TG_SUBMISSION_LEDGER.md` 追踪 10 大垂直 TG 渠道；
  - 2026-10-18 完成 3 个全新频道 Bot 投稿：`@SXJQR_BOT` (5.0万粉 LCGFX)、`@HEWKen_bot` (3.0万粉 资源分享)、`@noisewowbot` (1.6万粉 Efficiency全收录)；
  - 待后续爬虫持续监控抓取验证刊出率与带链情况。
- [ ] **NodeSeek 帖子维护与互动**：适时在帖子里挑选回复进行互动，利用“最新回复置顶”机制重新占领首页。
- [ ] **申请 NodeSeek「频道主」蓝标**：攒够一定鸡腿和活跃度后，按版规申请官方认证蓝标，提升论坛公信力。

---

## 阶段四：变现闭环（储备期）
- [ ] 订阅量破 200~500 后，接入高客单 SaaS 工具 Affiliate（CPS 佣金）与单月独占赞助位，拒绝低端弹窗广告。
