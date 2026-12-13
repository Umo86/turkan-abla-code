"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import JobForm from "@/components/jobs/JobForm";
import { useJobsT } from "@/components/jobs/JobPieces";

function NewJob() {
  const t = useJobsT();
  const searchParams = useSearchParams();
  return (
    <div className="mx-auto max-w-xl">
      <Link href="/customer/jobs" className="mb-2 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-gray-600 hover:text-black">
        <ArrowLeft size={16} aria-hidden="true" /> {t("jobs.list.title")}
      </Link>
      <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
        <h1 className="font-playfair text-2xl font-bold sm:text-3xl">{t("jobs.form.title")}</h1>
        <p className="mb-5 mt-1 text-sm text-gray-600">{t("jobs.form.subtitle")}</p>
        {/* `post=1` is the only thing a return from sign-in carries: it asks
            the form to post the job she already filled in. */}
        <JobForm initialCategory={searchParams.get("service") ?? undefined} autoPost={searchParams.get("post") === "1"} />
      </div>
    </div>
  );
}

/** Open to signed-out visitors: they fill the form first and sign in on submit. */
export default function NewJobPage() {
  return (
    <Suspense fallback={null}>
      <NewJob />
    </Suspense>
  );
}
