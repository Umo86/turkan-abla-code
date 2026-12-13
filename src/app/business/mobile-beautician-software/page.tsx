import type { Metadata } from "next";
import IndustryPage, { industryMetadata } from "@/components/marketing/IndustryPage";

const SLUG = "mobile-beautician-software";

export async function generateMetadata(): Promise<Metadata> {
  return industryMetadata(SLUG);
}

export default function Page() {
  return <IndustryPage slug={SLUG} />;
}
