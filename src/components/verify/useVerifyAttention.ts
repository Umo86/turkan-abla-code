"use client";

import { useEffect, useState } from "react";
import { VERIFY_ATTENTION_ATTR } from "@/lib/verifyLater";

export type VerifyAttention = "unconfirmed" | "keep" | null;

/**
 * What UnverifiedEmailBanner says is waiting for her (it marks <html> with
 * data-verify-attention): "unconfirmed" email, "keep" = "Check your details"
 * is open, or nothing. Free to read: no request of its own.
 */
export function useVerifyAttention(): VerifyAttention {
  const [value, setValue] = useState<VerifyAttention>(null);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => {
      const raw = root.getAttribute(VERIFY_ATTENTION_ATTR);
      setValue(raw === "keep" ? "keep" : raw ? "unconfirmed" : null);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: [VERIFY_ATTENTION_ATTR] });
    return () => observer.disconnect();
  }, []);
  return value;
}
