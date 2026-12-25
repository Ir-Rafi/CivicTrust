"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { recheckAuditChain } from "@/app/audit/actions";
import { ProgressButton } from "@/components/motion/progress-button";

export function RecheckAuditButton({ label, busyLabel }: { label: string; busyLabel: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <ProgressButton
      className="btn-sm"
      pending={pending}
      busyLabel={busyLabel}
      onClick={() => {
        startTransition(async () => {
          await recheckAuditChain();
          router.refresh();
        });
      }}
    >
      {label}
    </ProgressButton>
  );
}
