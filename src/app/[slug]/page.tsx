import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DirectBookingPage from "@/app/book/[businessId]/page";
import { businessLinkExists } from "@/lib/businessLinkServer";
import { serverT } from "@/utils/serverT";
import { commonMessages } from "@/lib/i18n/messages/common";

// One lookup per request, shared by the metadata and the page.
const linkExists = cache(businessLinkExists);

// A dead address gets the 404 page's own title in the visitor's language
// (app/not-found.tsx's metadata does not apply when a page calls notFound()).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if ((await linkExists(decodeURIComponent(slug))) !== false) return {};
  const t = await serverT(commonMessages);
  return { title: `${t("notFound.eyebrow")} | Turkan Abla` };
}

// The clean shareable link lives at turkanabla.com/{business-name}. Every
// static route takes precedence, so this catches real business slugs AND every
// mistyped or dead address on the site. Those used to render the booking
// page's "This booking link is not available" with a 200 status; an address
// that is not a business now gets the site-wide 404 page and a real 404 status.
export default async function SlugBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if ((await linkExists(decodeURIComponent(slug))) === false) notFound();
  return <DirectBookingPage params={Promise.resolve({ businessId: slug })} />;
}
