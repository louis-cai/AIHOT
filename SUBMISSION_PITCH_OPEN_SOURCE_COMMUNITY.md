# Indie Radar · @open_source_community 投稿自荐卡

> **目标渠道**：开源社区（[@open_source_community](https://t.me/open_source_community) · 关注体量 ~4.9 万）  
> **受众画像**：开源开发者、基础设施折腾者、实用工具与技术极客  
> **审核联系人**：[@HHX_rich](https://t.me/HHX_rich) / [@SatoShiNataMoto](https://t.me/SatoShiNataMoto)（私信投稿）  
> **渠道红线**：严禁黑灰/硬广/套壳水文；欢迎硬核开源项目、自建服务与开发者实用工具  
> **生成日期**：2026-11-02  

---

## 模块一：管理员私信破冰与自荐说明（发给 @HHX_rich / @SatoShiNataMoto）

管理员您好！关注群组与频道很久了，看到社区一直专注于纯净开源软件与实用开发者工具的分享。

我们做了一个完全开源、零广告的出海与独立开发情报管道 **Indie Radar**。不同于市面上二手泛滥的商业营销号，我们基于开源底座（pg-boss + pgvector 语义向量聚类）做了大幅二次开发，每天自动扫描 Product Hunt、Hacker News、GitHub、V2EX 等一手信源，自动过滤 90% 营销噪音，并将所有高分情报每日定时自动归档沉淀到 GitHub 仓库（Markdown 格式公开透明）。

知道社区对广告和水文要求极高，我们全站与推送**零商业广告、零返利推广、代码与归档数据完全开源**。

特向社区自荐！如果觉得对群友和开发者有帮助，欢迎随手转发到频道；下方附上了排版完整的即用型推荐卡片。非常感谢！

---

## 模块二：即用型频道发布排版文案（管理员可一键直接转发/广播）

```markdown
🛠 **Indie Radar · 出海与独立开发高信号开源情报站**

每天翻 Product Hunt、HN、GitHub 时，是否经常被套壳互吹、加密货币软广和大厂公关稿淹没？

**Indie Radar** 是一套专为开发者打造的开源情报降噪与每日精选系统。全站严守开源底色，坚持**零商业广告、零返利推广**，只保留真正能落地的高分项目与变现实录：

✨ **核心特性与开源资产：**
• 📦 **每日 GitHub 自动化归档**：精选情报每天自动打卡沉淀为公开 Markdown 归档，数据完全透明、可索引、永久免费查阅；
• 🧠 **pgvector 语义聚类去重**：依托开源向量数据库与多维评分漏斗，自动聚合多源同类事件，砍掉 90% 以上二手营销号与垃圾 PR；
• 🛡️ **严格防打扰与纯净体验**：门槛 ≥70 分硬核入选，单日严格限频，夜间静默免打扰，无任何广告夹带；
• 🌐 **全开放生态接入**：除 Web 端与 RSS 外，原生提供公开 API、llms.txt 与 Agent MCP 接入协议。

🔗 **项目与直链索引：**
🌐 **官方网站**：https://radar.everythingisok.top
📦 **GitHub 仓库**：https://github.com/louis-cai/daily-indie-radar
📡 **Telegram 频道**：https://t.me/IndieRadarPro

#开源神器 #开发者工具 #独立开发 #GitHub #情报雷达
```

---

## 模块三：技术底座与开源极客验资（供管理员查验）

1. **开源架构透明**：
   - 数据管线底座基于 `AIHOT`（MIT 协议）深度二次开发；
   - 任务调度使用 `pg-boss` 持久化异步队列；
   - 语义去重与事件聚类采用 PostgreSQL + `pgvector` 向量相似度算法；
   - 每日精选由 GitHub Actions / 定时 Worker 自动推送同步至公开仓库 `daily-indie-radar`。

2. **三大核心直链核验**：
   - **官方网站**：`https://radar.everythingisok.top`（极简无广告，支持 RSS 与深色模式）
   - **GitHub 仓库**：`https://github.com/louis-cai/daily-indie-radar`（每日自动化归档、历史数据全公开）
   - **Telegram 频道**：`https://t.me/IndieRadarPro`（仅高分精选广播，防刷静默机制）

3. **社区受众契合度分析**：
   - 契合 `@open_source_community` 对“实用工具、基础设施、Linux/服务器自建、自动化开源”的核心偏好；
   - 零商业化盈利诉求，纯公共数据基建，天然避开管理员反感推广的防御机制。
