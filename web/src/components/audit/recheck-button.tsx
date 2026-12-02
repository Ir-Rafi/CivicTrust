"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { recheckAuditChain } from "@/app/audit/actions";

export function RecheckAuditButton({ label }: { label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className="btn btn-filled btn-sm"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          await recheckAuditChain();
          router.refresh();
        });
      }}
    >
      {label}
    </button>
  );
}
