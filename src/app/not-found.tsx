import type { Metadata } from "next";
import NotFoundScreen from "@/components/NotFoundScreen";
import { serverT } from "@/utils/serverT";
import { commonMessages } from "@/lib/i18n/messages/common";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(commonMessages);
  return { title: `${t("notFound.eyebrow")} | Turkan Abla` };
}

export default function NotFound() {
  return <NotFoundScreen />;
}
