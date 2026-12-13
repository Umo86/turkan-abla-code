"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { GA_MEASUREMENT_ID, META_PIXEL_ID } from "@/lib/analytics";
import { CONSENT_CHANGED_EVENT, readConsent } from "@/lib/cookieConsent";

/**
 * GA4 and the Meta Pixel are NOT strictly necessary under PECR reg. 6, so
 * neither loader may run before the visitor consents. Two gates, both required:
 *
 *   1. The env var (see src/lib/analytics.ts) - absent, the provider does not
 *      exist for this deployment at all.
 *   2. consent.analytics === true - absent, nothing renders, no script tag is
 *      injected, no request leaves the browser. Rendering null is the gate:
 *      next/script only injects on mount.
 *
 * The component listens for the banner's CONSENT_CHANGED_EVENT, so accepting
 * takes effect immediately without a reload, and a mid-session withdrawal
 * (footer, "Manage cookies") disables both providers in place:
 *   - GA4: the documented `ga-disable-<ID>` window flag plus a Consent Mode
 *     update, because GA4's enhanced measurement auto-tracks SPA history
 *     changes after load.
 *   - Meta: `fbq('consent', 'revoke')`, the pixel's own kill switch.
 * Custom events are additionally gated in src/lib/analytics.ts.
 */
export default function AnalyticsScripts() {
  const [analyticsAllowed, setAnalyticsAllowed] = useState(false);

  useEffect(() => {
    const sync = () => {
      const allowed = readConsent()?.analytics === true;
      setAnalyticsAllowed(allowed);

      // Flip already-loaded providers when consent changes mid-session.
      const w = window as unknown as Record<string, unknown>;
      if (GA_MEASUREMENT_ID) w[`ga-disable-${GA_MEASUREMENT_ID}`] = !allowed;
      if (window.gtag) {
        window.gtag("consent", "update", {
          analytics_storage: allowed ? "granted" : "denied",
          ad_storage: allowed ? "granted" : "denied",
        });
      }
      if (window.fbq) window.fbq("consent", allowed ? "grant" : "revoke");
    };
    sync();
    window.addEventListener(CONSENT_CHANGED_EVENT, sync);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, sync);
  }, []);

  // The consent gate. Nothing below this line exists in the DOM until the
  // visitor has positively opted in - do not move script markup above it.
  if (!analyticsAllowed) return null;

  return (
    <>
      {GA_MEASUREMENT_ID && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
          <Script id="ga4-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              window.gtag = gtag;
              gtag('js', new Date());
              gtag('config', '${GA_MEASUREMENT_ID}');
            `}
          </Script>
        </>
      )}
      {META_PIXEL_ID && (
        <Script id="meta-pixel-init" strategy="afterInteractive">
          {`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${META_PIXEL_ID}');
            fbq('track', 'PageView');
          `}
        </Script>
      )}
    </>
  );
}
