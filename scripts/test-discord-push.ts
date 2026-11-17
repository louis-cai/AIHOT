import { sendDiscordPost } from "@aihot/backend/notify/discord";
import { config } from "@aihot/backend/config";

async function main() {
  const res = await sendDiscordPost({
    titleZh: "iimos 开源：一个能改写自己界面与服务端的自修改 Agent",
    summaryZh: "【这是什么】出厂只有一个极简对话框，界面、服务端、工具、提示词都是它自己的源码。\n【商业逻辑】将自修改能力作为极客卖点，切入开发者本地自治工作流。\n【技术状态】开源脚手架，开箱即用。\n【体验】https://github.com/...",
    reasonZh: "作者把 Agent 的演化边界推到极致，适合作为本地化 Agent 架构参考。",
    url: config.siteUrl
  });
  console.log("Send Discord result:", res);
}

main();
