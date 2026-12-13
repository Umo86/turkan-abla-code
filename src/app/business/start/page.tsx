import BusinessStartWizard from "@/components/business-onboarding/BusinessStartWizard";

/**
 * Business sign-up: five steps (account, business, offer, where, hours), the
 * step in the URL (?step=1..5). Sign-in only lives at /business/login, which
 * redirects ?mode=register, ?onboarding=1 and ?ref= here (next.config.ts).
 */
export default function BusinessStartPage() {
  return <BusinessStartWizard />;
}
