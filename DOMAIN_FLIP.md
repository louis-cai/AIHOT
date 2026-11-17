# 域名切换：`radar.everythingisok.top` → `indieradar.cc`

状态（2026-11-17）：代码已就绪并通过测试；**尚未部署**，PM2 未重启，`SITE_URL` 仍是旧域名。
隧道公网主机名由 Louis 在 Cloudflare 后台添加，不由本仓库的部署脚本处理。

## 改了什么

| 文件 | 改动 |
| --- | --- |
| `apps/web/app/lib/host-redirect.server.ts`（新增） | 纯函数 `hostRedirectLocation(rawUrl, hostHeader)`：主机名是 `radar.everythingisok.top`、`www.radar.everythingisok.top` 或 `www.<SITE_URL 主机>` 时，返回 `<SITE_URL> + 原 path + 原 query`；其余一律返回 `null`。规范域名从 `SITE_URL` 读，每个请求读一次。 |
| `apps/web/server.ts` | `handle()` 最前面调用上面的函数：命中即 `301` + `Location`（`Cache-Control: public, max-age=300`）。位置在 `/tg`、redirect 表、静态文件、api 代理之前，所以每个路由都受同一条规则管。 |
| `site/site.ts` | `SITE.defaultUrl` 由 `https://radar.everythingisok.top` 改为 `https://indieradar.cc`（只影响没设置 `SITE_URL` 的兜底）。 |
| `apps/web/app/lib/seo.ts` | 删掉写死的旧域名兜底，改为 `process.env.SITE_URL || SITE.defaultUrl`。 |
| `apps/web/tests/host-redirect.test.ts`（新增） | 5 个用例：旧域名与两个 `www` 变体 301 且 path/query 原样；规范域名与无关域名不动；`/tg` 跳转后在新域名上写点击行；新域名页面的 canonical/og:url；纯函数边角（缺 Host、带端口、大写、非法 `SITE_URL`）。 |
| `tests/domain-flip.test.ts`（新增，需数据库） | 2 个用例：`sitemap.xml` 的每个 `<loc>` 都在 `https://indieradar.cc` 下且文档里只有一个主机名；`feed.xml`/`feed/all.xml`/`feed/daily.xml` 的 `<link>` 用新域名；`robots.txt` 只有一行 `Sitemap: https://indieradar.cc/sitemap.xml`，文件里绝对地址恰好 1 个。 |

`robots.txt` 与 `sitemap.xml` 的代码没有改：两者本来就只从配置取地址（`site/public/robots.txt` 的 `{{siteUrl}}` → `config.siteUrl`；sitemap 的 `<loc>` → `publication/links.ts` 的 `siteUrl()`）。

## 唯一不在 Git 里的改动

根目录 `.env`（已 gitignore）：

```
SITE_URL=https://indieradar.cc
```

`.env` 是 `server.ts` 和 `packages/backend/src/config.ts` 共同读的来源：两者在 import 之后加载根 `.env`，只填 `process.env` 里还没有的键。

## 重启命令

PM2 现状（`pm2 describe`）：`indie-radar-web` 的 `exec cwd` 是 `apps/web`，脚本是 `bash -c node server.ts`；`indie-radar-api` 是 `bash -c npx tsx apps/api/src/main.ts`，cwd 在仓库根。`pm2 env` 里没有 `SITE_URL`，所以进程启动时读到的就是 `.env` 的值。

改完 `.env` 后执行（web 与 api 都要重启：页面 canonical 由 web 渲染，RSS/sitemap/robots 由 api 提供；`site/site.ts`、`seo.ts` 的改动在 web 的构建产物里，所以先构建）：

```bash
cd /home/louis/candi-tasks/indie-radar
# 先改 .env 的 SITE_URL 行，再：
npm run build -w @aihot/web
pm2 restart indie-radar-web indie-radar-api
```

重启后 10 秒的自检（在 VPS 上跑）：

```bash
cd /home/louis/candi-tasks/indie-radar
curl -s http://127.0.0.1:3000/robots.txt | tail -1                          # Sitemap: https://indieradar.cc/sitemap.xml
curl -s -H 'Host: indieradar.cc' http://127.0.0.1:3000/ | grep -o '<link rel="canonical"[^>]*>'
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -H 'Host: radar.everythingisok.top' 'http://127.0.0.1:3000/all?page=2'
                                                                          # 301 https://indieradar.cc/all?page=2
```

## 顺序（隧道就绪之后）

1. Louis 在 Cloudflare 后台把 `indieradar.cc` 和 `www.indieradar.cc` 指向隧道（两个都要，`www` 的 301 依赖它有自己的入口）。
2. 验证新域名已到本站：`curl -sI https://indieradar.cc/` 返回本站的 `200`。
3. 改 `.env` 的 `SITE_URL`，执行上面的 `pm2 restart`。
4. 跑上面的自检，再对线上复验：`curl -sI https://radar.everythingisok.top/all?page=2` 应是 `301` 到 `https://indieradar.cc/all?page=2`。
5. 把 `https://indieradar.cc/sitemap.xml` 提交给 Search Console / IndexNow。

## 回滚

1. `.env` 的 `SITE_URL` 改回 `https://radar.everythingisok.top`，`pm2 restart indie-radar-web indie-radar-api`。
   这样地址类输出全部回到旧域名，且跳转中间件自动失效：规范主机等于 `PREVIOUS_HOSTS` 里的旧域名时，函数在第一步就返回 `null`，不再 301。
2. 需要连代码一起退：`git revert <本次 commit>`，再 `pm2 restart indie-radar-web`。
3. 已经发出的 301 在浏览器里最多存活 300 秒（`max-age=300`），回滚后 5 分钟内自愈；这是把 301 写成短缓存、不写 `immutable` 的原因。
4. Pages 侧的旧重定向项目 `indieradar-cc` 已删除，回滚不需要它：旧域名由本仓库的中间件回答。

## 本次没做（有意留在范围外）

- `packages/backend/src/notify/x.ts`、`notify/selected.ts`、`notify/discord.ts`、`bot/query-bot.ts` 里写死的旧域名仍在用：这些是站外推送的链接，切换后靠 301 落到新域名，不影响访问，但会多一跳。
- `GROWTH_LOG.md`、`V2EX_POST_W1_FINAL.md`、`SUBMISSION_PITCH_OPEN_SOURCE_COMMUNITY.md` 等历史文档仍写旧域名（历史记录，不改）。
