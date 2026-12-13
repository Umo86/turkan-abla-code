import type { Metadata } from "next";
import { Mail, Clock, Building2 } from "lucide-react";
import StaticPage, { Section } from "@/components/StaticPage";
import WhatsAppIcon from "@/components/WhatsAppIcon";
import { supportWhatsappUrl } from "@/lib/whatsapp";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("contact.metaTitle"),
    description: t("contact.metaDescription"),
  };
}

export default async function ContactPage() {
  const t = await serverT(marketingMessages);
  const waUrl = supportWhatsappUrl(t("contact.wa.message"));

  return (
    <StaticPage
      eyebrow={t("contact.eyebrow")}
      title={t("contact.title")}
      intro={t("contact.intro")}
    >
      <Section title={t("contact.general.title")}>
        <p className="flex items-center gap-3">
          <Mail size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />
          <a href="mailto:support@turkanabla.com" className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">support@turkanabla.com</a>
        </p>
      </Section>

      <Section title={t("contact.business.title")}>
        <p className="flex items-center gap-3">
          <Building2 size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />
          <a href="mailto:partners@turkanabla.com" className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">partners@turkanabla.com</a>
        </p>
        {waUrl ? (
          <p className="flex items-center gap-3">
            <WhatsAppIcon className="h-[18px] w-[18px] shrink-0 text-accent-ink" />
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] max-w-full items-center font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">{t("contact.wa.label")}</a>
          </p>
        ) : null}
      </Section>

      <Section title={t("contact.response.title")}>
        <p className="flex items-center gap-3">
          <Clock size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />
          {t("contact.response.body")}
        </p>
      </Section>
    </StaticPage>
  );
}
