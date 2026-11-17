import { sendTelegramPost } from "@aihot/backend/notify/telegram";
import { itemUrl } from "@aihot/backend/publication/links";
import { closeDb } from "@aihot/backend/db";

async function main() {
  const channel = "@IndieRadarPro";

  const post = {
    chatId: channel,
    titleZh: "Carrier-Explode 上线：解码 iPhone、Pixel 与 Galaxy 的运营商配置",
    summaryZh: "【这是什么】一个持续归档主流手机品牌 carrier settings 的工具，附带常见基带配置的解码器与解释。\n【商业逻辑】瞄准运营商配置信息分散、缺乏系统整理的痛点，已获 HN 361 分关注和部分爱好者群体使用。\n【技术状态】作者的个人 side project，仍在校验假设、完善中。\n【体验】https://carrierexplode.com/",
    reasonZh: "作者把分散在各大手机品牌里的 carrier settings 持续归档并提供解码说明，是小众痛点做成实用工具的参考。",
    tags: ["新出海产品", "开源神器"],
    url: "https://carrierexplode.com/",
    itemUrl: itemUrl("demo-article-id")
  };

  console.log("Sending real article card to", channel);
  const res = await sendTelegramPost(post);
  console.log("Send result:", res);

  await closeDb();
}

main();
