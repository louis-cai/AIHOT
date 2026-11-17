// Every Telegram ask on the site is counted the same way: the button points at the site's own
// /tg?src=<placement>, which logs the click and then redirects to the channel (tg-redirect.server.ts).
// A new placement is added here, so a page cannot invent an unlabelled row.
export const TG_PLACEMENTS = ["home_block", "item_block", "footer_icon", "more_link", "about_link"] as const;

export type TgPlacement = (typeof TG_PLACEMENTS)[number];

/** The href a Telegram button uses: first-party, counted, no third-party script and no cookie. */
export function tgHref(placement: TgPlacement): string {
  return `/tg?src=${placement}`;
}
