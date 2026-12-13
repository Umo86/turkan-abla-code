"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";

/**
 * Signed-out visitors are sent to the usual email-code sign-in and brought back
 * to `returnTo`. Purely a convenience: every /api/jobs route checks the
 * session and the customer role on the server.
 */
export default function CustomerGate({ returnTo, children }: { returnTo: string; children: React.ReactNode }) {
  const { user, loading } = useSupabaseUser();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user) router.replace(`/customer?redirect=${encodeURIComponent(returnTo)}`);
  }, [loading, user, returnTo, router]);
  if (loading || !user) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="animate-spin text-accent-ink" aria-hidden="true" />
      </div>
    );
  }
  return <>{children}</>;
}
