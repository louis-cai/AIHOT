import { SUBSCRIBE } from "@aihot/site";
import { IconArrowRight, IconTelegram } from "../../components/icons";
import { tgHref, type TgPlacement } from "../../lib/tg";

/**
 * The site's one ask: a short factual line about the channel and one button. It sits after the first
 * screen of the home feed and after an item's body. The button is a plain link, so it works without
 * JavaScript, and it points at /tg rather than at Telegram: the server counts the click first, then
 * redirects. `rel="noopener"` (not "noreferrer") keeps the referer, which is what the log records.
 */
export function SubscribeBlock({ placement, className = "" }: { placement: TgPlacement; className?: string }) {
  const headingId = `subscribe-${placement}`;
  return (
    <section
      aria-labelledby={headingId}
      className={`card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5 ${className}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true" className="mt-px grid size-9 shrink-0 place-items-center rounded-control bg-accent-soft text-accent">
          <IconTelegram size={18} />
        </span>
        <div className="min-w-0">
          <h2 id={headingId} className="text-[15.5px] font-bold leading-snug text-ink lg:text-[16.5px]">
            {SUBSCRIBE.title}
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-3">{SUBSCRIBE.note}</p>
        </div>
      </div>
      <a
        href={tgHref(placement)}
        target="_blank"
        rel="noopener"
        className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent px-5 text-[13.5px] font-semibold text-accent-contrast transition-colors hover:bg-accent-ink sm:w-auto"
      >
        {SUBSCRIBE.button}
        <IconArrowRight size={15} />
      </a>
    </section>
  );
}
