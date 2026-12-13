import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { jobsMessages } from "@/lib/i18n/messages/jobs";

/** Route title for /customer/jobs/** (the pages are client components). Private: never indexed. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(jobsMessages);
  return {
    title: t("jobs.list.metaTitle"),
    robots: { index: false, follow: false },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-gray-50 px-4 py-6 sm:px-6 md:py-10">{children}</main>;
}
