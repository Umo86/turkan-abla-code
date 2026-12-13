import { Images, Play } from "lucide-react";
import InstagramIcon from "@/components/InstagramIcon";
import InstagramTileImage from "@/components/instagram/InstagramTileImage";
import { getInstagramFeed } from "@/lib/instagramServer";
import { homeMessages } from "@/lib/i18n/messages/home";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/social";
import { serverT } from "@/utils/serverT";

/**
 * Homepage "Socialise with us": the brand Instagram handle, a follow button and
 * the account's latest posts. The grid is fetched server-side and cached for
 * 30 minutes (src/lib/instagramServer.ts), so new posts show up without a
 * redeploy. With no token, or when Instagram fails, the section is just the
 * follow card (no placeholder tiles).
 *
 * Rendered inside <Suspense> on the homepage, so a slow Instagram response
 * never holds up the rest of the page.
 */

const GRID = "mt-8 grid grid-cols-3 gap-2 sm:gap-3 md:mt-10 md:grid-cols-6";
const TILE =
  "group relative block aspect-square overflow-hidden rounded-xl bg-neutral-900 outline-none ring-offset-2 ring-offset-black focus-visible:ring-2 focus-visible:ring-accent md:rounded-2xl";

/**
 * One self-contained black card: gold Instagram mark, heading, one line of
 * copy and a single "follow" button that names the handle. When real posts
 * exist the grid slots in underneath; when they do not, the card stands on its
 * own - no empty tiles pretending to be posts.
 */
export async function InstagramSectionShell({ children }: { children: React.ReactNode }) {
  const t = await serverT(homeMessages);
  return (
    <section aria-labelledby="home-social-title" className="border-t border-black/[.08] bg-white py-16 md:py-20">
      <div className="container-page">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between md:gap-10">
          <div>
            <p className="eyebrow mb-3 flex items-center gap-2"><InstagramIcon className="h-4 w-4" />{t("home.social.eyebrow")}</p>
            <h2 id="home-social-title" className="section-title">{t("home.social.title")}</h2>
            <p className="mt-3 max-w-md text-base leading-relaxed text-gray-600">{t("home.social.intro")}</p>
          </div>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-outline w-full shrink-0 flex-wrap gap-x-2 gap-y-0 py-2 sm:w-auto"
          >
            <span className="whitespace-nowrap">{t("home.social.followCta")}</span>
            <span className="whitespace-nowrap font-normal text-gray-600">{INSTAGRAM_HANDLE}</span>
            <span className="sr-only"> {t("home.social.newTab")}</span>
          </a>
        </div>
        {children}
      </div>
    </section>
  );
}

export default async function InstagramFeedGrid() {
  const [t, tiles] = await Promise.all([serverT(homeMessages), getInstagramFeed()]);
  // No posts (no token, or Instagram failed): render nothing - the follow
  // card above stands alone rather than showing empty tiles.
  if (tiles.length === 0) return null;

  const fallbackAlt = t("home.social.postFallbackAlt", { handle: INSTAGRAM_HANDLE });
  return (
    <ul className={GRID}>
      {tiles.map((tile) => (
        <li key={tile.id}>
          <a href={tile.permalink} target="_blank" rel="noopener noreferrer" className={TILE}>
            <InstagramTileImage src={tile.imageUrl} alt={tile.alt || fallbackAlt} />
            {/* Subtle on-brand hover: a dark veil with the gold glyph. */}
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition duration-300 group-hover:bg-black/35 group-focus-visible:bg-black/35">
              <InstagramIcon className="h-7 w-7 text-accent opacity-0 transition duration-300 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </span>
            {tile.kind !== "image" && (
              <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white md:right-2 md:top-2 md:h-7 md:w-7">
                {tile.kind === "video" ? (
                  <Play className="h-3 w-3 fill-current md:h-3.5 md:w-3.5" aria-hidden="true" />
                ) : (
                  <Images className="h-3 w-3 md:h-3.5 md:w-3.5" aria-hidden="true" />
                )}
                <span className="sr-only">{t(tile.kind === "video" ? "home.social.video" : "home.social.carousel")}</span>
              </span>
            )}
            <span className="sr-only"> {t("home.social.newTab")}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
