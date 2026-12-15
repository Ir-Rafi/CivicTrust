"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/** Query strings can hold search filters, issue numbers or sign-in codes, so only the page path is sent. */
function pathOnly(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: event.url.split(/[?#]/)[0] };
}

/** Vercel Web Analytics: counts page views without cookies. Sends data only from a Vercel deployment. */
export function VisitAnalytics() {
  return <Analytics beforeSend={pathOnly} />;
}
