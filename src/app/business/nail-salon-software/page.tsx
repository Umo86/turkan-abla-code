import type { Metadata } from "next";
import IndustryPage, { industryMetadata } from "@/components/marketing/IndustryPage";

const SLUG = "nail-salon-software";

export async function generateMetadata(): Promise<Metadata> {
  return industryMetadata(SLUG);
}

export default function Page() {
  return <IndustryPage slug={SLUG} />;
}
