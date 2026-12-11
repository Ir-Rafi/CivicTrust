"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

type IntentLinkProps = Omit<ComponentProps<typeof Link>, "prefetch" | "onMouseEnter" | "onFocus">;

export function IntentLink(props: IntentLinkProps) {
  const [intent, setIntent] = useState(false);
  const prepare = () => setIntent(true);

  return (
    <Link {...props} prefetch={intent ? true : false} onMouseEnter={prepare} onFocus={prepare} />
  );
}
