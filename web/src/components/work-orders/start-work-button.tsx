"use client";

import { Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { uiStartWork } from "@/app/actions/ui";

/** The crew marks an open work order as started; the page then shows the repair-photo step. */
export function StartWorkButton({ workOrderId, labels }: { workOrderId: number; labels: { startWork: string; startWorkHint: string } }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function start() {
    setError(null);
    startTransition(async () => {
      const res = await uiStartWork({ workOrderId });
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <p className="label-small">{labels.startWorkHint}</p>
      <button type="button" className="btn btn-filled" disabled={pending} onClick={start} style={{ alignSelf: "flex-start" }}>
        <Play size={16} aria-hidden /> {labels.startWork}
      </button>
    </div>
  );
}
