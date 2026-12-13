"use client";

import CustomerGate from "@/components/jobs/CustomerGate";
import { CustomerJobsList } from "@/components/jobs/CustomerJobs";

export default function MyJobsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <CustomerGate returnTo="/customer/jobs">
        <CustomerJobsList />
      </CustomerGate>
    </div>
  );
}
