import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { customerMessages } from "@/lib/i18n/messages/customer";
import UnverifiedEmailBanner from "@/components/verify/UnverifiedEmailBanner";

/** Route-specific tab title (the page itself is a client component, so its metadata lives here). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(customerMessages);
  return {
    title: t("meta.authTitle"),
    description: t("meta.authDescription"),
    alternates: { canonical: "/customer" },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  // Verify later: the slim "Please confirm your email" bar on every customer
  // account page (it renders nothing on /customer itself, for signed-out
  // visitors and for confirmed accounts).
  return (
    <>
      <UnverifiedEmailBanner />
      {children}
    </>
  );
}
