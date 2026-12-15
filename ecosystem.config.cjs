// PM2 definitions for this deployment, matching the processes that run here:
// `pm2 ls` shows indie-radar-worker, indie-radar-api, indie-radar-web and indie-radar-tg-bot, each started
// as `bash -c ...` from the repository (the web app from apps/web).
//
// NOTIFY_LIVE=1 is the only thing that lets a notification leave a process. The worker (content pushes and
// the feedback sweep) and the api (the worker watchdog) send; production must run both with it. A process
// started without it still runs, but every send is refused with one stderr line, so a test run or an
// ad-hoc script cannot post to a public channel.
module.exports = {
  apps: [
    {
      name: "indie-radar-worker",
      cwd: __dirname,
      script: "/usr/bin/bash",
      args: ["-c", "npx tsx apps/worker/src/main.ts"],
      interpreter: "none",
      // Let a paid call in flight finish before the process is killed.
      kill_timeout: 210000,
      env: { NOTIFY_LIVE: "1" },
    },
    {
      name: "indie-radar-api",
      cwd: __dirname,
      script: "/usr/bin/bash",
      args: ["-c", "npx tsx apps/api/src/main.ts"],
      interpreter: "none",
      env: { NOTIFY_LIVE: "1" },
    },
    {
      name: "indie-radar-web",
      cwd: `${__dirname}/apps/web`,
      script: "/usr/bin/bash",
      args: ["-c", "node server.ts"],
      interpreter: "none",
    },
    {
      name: "indie-radar-tg-bot",
      cwd: __dirname,
      script: "/usr/bin/bash",
      args: ["-c", "npx tsx packages/backend/src/bot/query-bot.ts"],
      interpreter: "none",
    },
  ],
};
