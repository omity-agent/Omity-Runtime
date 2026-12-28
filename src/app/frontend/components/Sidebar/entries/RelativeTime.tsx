import { useEffect, useState } from "react";

import { sessionTime } from "../sessions";
interface Props {
  className?: string;
  locale: string;
  updatedAt: number;
}
export function RelativeTime({ className, locale, updatedAt }: Props) {
  return (
    <RelativeTimeValue
      className={className}
      key={updatedAt}
      locale={locale}
      updatedAt={updatedAt}
    />
  );
}
function RelativeTimeValue({ className, locale, updatedAt }: Props) {
  const [now, setNow] = useState(Date.now),
    { label, refreshAt } = sessionTime(updatedAt, locale, now);
  useEffect(() => {
    if (refreshAt === undefined) {
      return undefined;
    }
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, refreshAt - Date.now()));
    return () => clearTimeout(timer);
  }, [refreshAt]);
  return (
    <time className={className} dateTime={new Date(updatedAt * 1000).toISOString()}>
      {label}
    </time>
  );
}
