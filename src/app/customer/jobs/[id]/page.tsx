"use client";

import { use } from "react";
import CustomerGate from "@/components/jobs/CustomerGate";
import { CustomerJobDetail } from "@/components/jobs/CustomerJobs";

export default function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <CustomerGate returnTo={`/customer/jobs/${encodeURIComponent(id)}`}>
      <CustomerJobDetail jobId={id} />
    </CustomerGate>
  );
}
