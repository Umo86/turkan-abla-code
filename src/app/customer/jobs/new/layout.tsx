import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { jobsMessages } from "@/lib/i18n/messages/jobs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(jobsMessages);
  return { title: t("jobs.form.metaTitle"), robots: { index: false, follow: false } };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
