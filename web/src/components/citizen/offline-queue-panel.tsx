"use client";

import { CloudOff, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { uiSyncQueuedReport } from "@/app/actions/ui";
import { dateTime } from "@/lib/format";
import { fill, num, type Dict, type Lang } from "@/lib/i18n";
import {
  listQueued,
  markAttempt,
  offlineQueueSupported,
  pruneExpired,
  QUEUE_CHANGED_EVENT,
  removeQueued,
  syncFormData,
  type QueuedReport,
} from "@/lib/offline-queue";
import { queueActionFor, type SyncErrorCode } from "@/lib/offline-report-rules";

/** While items wait and the phone is online, try again this often. */
const RETRY_MS = 60_000;

type Notice = { id: string; kind: "sent"; issueId: number; merged: boolean } | { id: string; kind: "dropped"; reason: SyncErrorCode } | { id: string; kind: "expired"; count: number };

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/**
 * Reports saved on this phone while offline: listed with their photo, sent automatically when the
 * connection returns (and every minute while any wait), and removed when sent, finally refused or
 * older than one day.
 */
export function OfflineQueuePanel({ accountId, lang, t }: { accountId: string; lang: Lang; t: Pick<Dict, "citizen" | "errors"> }) {
  const router = useRouter();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [items, setItems] = useState<QueuedReport[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [sending, setSending] = useState(false);
  const running = useRef(false);

  const refresh = useCallback(async () => {
    if (!offlineQueueSupported()) return;
    setItems(await listQueued(accountId));
  }, [accountId]);

  const sync = useCallback(async () => {
    if (running.current || !offlineQueueSupported() || !navigator.onLine) return;
    running.current = true;
    setSending(true);
    try {
      const expired = await pruneExpired();
      const fresh: Notice[] = expired ? [{ id: `exp-${Date.now()}`, kind: "expired", count: expired }] : [];
      let sentAny = false;
      for (const item of await listQueued(accountId)) {
        let result: Awaited<ReturnType<typeof uiSyncQueuedReport>> | "network_error";
        try {
          result = await uiSyncQueuedReport(syncFormData(item));
        } catch {
          result = "network_error"; // the request never reached the server
        }
        const action = queueActionFor(result);
        if (action === "sent" && result !== "network_error" && result.ok) {
          await removeQueued(item.clientReportId);
          fresh.push({ id: item.clientReportId, kind: "sent", issueId: result.issueId, merged: result.kind === "merged" });
          sentAny = true;
        } else if (action === "drop" && result !== "network_error" && !result.ok) {
          await removeQueued(item.clientReportId);
          fresh.push({ id: item.clientReportId, kind: "dropped", reason: result.error });
        } else {
          await markAttempt(item, result === "network_error" ? "network" : result.ok ? null : result.error);
          if (result === "network_error") break; // the connection is gone again; stop until it returns
        }
      }
      if (fresh.length) setNotices((n) => [...fresh, ...n].slice(0, 6));
      if (sentAny) router.refresh();
    } finally {
      running.current = false;
      setSending(false);
      await refresh();
    }
  }, [accountId, refresh, router]);

  // Load, prune and send on open; refresh when the form saves a report.
  useEffect(() => {
    if (!offlineQueueSupported()) return;
    const onChange = () => void refresh();
    window.addEventListener(QUEUE_CHANGED_EVENT, onChange);
    void sync();
    return () => window.removeEventListener(QUEUE_CHANGED_EVENT, onChange);
  }, [refresh, sync]);

  // Send as soon as the connection comes back (not on every list change).
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) void sync();
    wasOnline.current = online;
  }, [online, sync]);

  // While items wait and the phone is online, try again once a minute.
  const waiting = items.length > 0;
  useEffect(() => {
    if (!online || !waiting) return;
    const timer = setInterval(() => void sync(), RETRY_MS);
    return () => clearInterval(timer);
  }, [online, waiting, sync]);

  if (items.length === 0 && notices.length === 0) return null;

  const reason = (code: SyncErrorCode) =>
    code === "too_old" ? t.errors.tooOld : code === "not_civic" ? t.errors.rejected : code === "outside_area" ? t.errors.outsideArea : code === "bad_file" ? t.errors.badFile : t.errors.generic;

  return (
    <section className="panel stack" style={{ gap: 10, marginBottom: 16 }} aria-live="polite">
      {items.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="title-medium">{fill(t.citizen.offlineTitle, { n: num(items.length, lang) })}</div>
            {!online && (
              <span className="tag moderate">
                <CloudOff size={14} aria-hidden /> {t.citizen.offlineNoConnection}
              </span>
            )}
          </div>
          <p className="label-small">{t.citizen.offlineNote}</p>
          <ul className="stack" style={{ gap: 8 }}>
            {items.map((i) => (
              <li key={i.clientReportId} className="flex items-center gap-3">
                <Thumb photo={i.photo} />
                <span className="label-small">
                  {fill(t.citizen.offlineSavedAt, { time: dateTime(i.queuedAt, lang) })}
                  {i.attempts > 0 && <span style={{ display: "block" }}>{fill(t.citizen.offlineTries, { n: num(i.attempts, lang) })}</span>}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-tonal btn-sm" disabled={!online || sending} onClick={() => void sync()} style={{ alignSelf: "flex-start" }}>
            <RefreshCw size={14} aria-hidden className={sending ? "animate-spin" : undefined} /> {sending ? t.citizen.offlineSending : t.citizen.offlineSendNow}
          </button>
        </>
      )}
      {notices.map((n) =>
        n.kind === "sent" ? (
          <p key={n.id} className="notice success">
            {n.merged ? t.citizen.offlineSentMerged : t.citizen.offlineSent}{" "}
            <Link href={`/citizen/issues/${n.issueId}`} className="text-link">
              #CT-{n.issueId}
            </Link>
          </p>
        ) : n.kind === "dropped" ? (
          <p key={n.id} className="notice error">
            {t.citizen.offlineDropped} {reason(n.reason)}
          </p>
        ) : (
          <p key={n.id} className="notice">
            {fill(t.citizen.offlineExpired, { n: num(n.count, lang) })}
          </p>
        ),
      )}
    </section>
  );
}

/** A saved photo's preview; its temporary URL is released when the item goes away. */
function Thumb({ photo }: { photo: Blob }) {
  const url = useMemo(() => URL.createObjectURL(photo), [photo]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  // eslint-disable-next-line @next/next/no-img-element -- local blob preview
  return <img src={url} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />;
}
