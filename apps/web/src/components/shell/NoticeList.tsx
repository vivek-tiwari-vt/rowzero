"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { LIST_ITEM } from "@/lib/motion";
import { withBusiness } from "@/lib/pages";
import { dayTime } from "@/lib/when";
import { useFeed } from "@/state/feed";
import { NotificationIcon } from "./NotificationIcon";
import { useNotices } from "./useNotices";

export function NoticeList({ onOpen }: { onOpen: () => void }) {
  const { lines, loading, failed, reload } = useFeed();
  const toNotice = useNotices();

  if (loading) return <Skeleton className="m-3 h-toast w-auto" />;
  if (lines.length === 0) {
    return (
      <div className="p-3">
        {failed ? (
          <EmptyState message="Notifications could not be loaded." action={<Button variant="quiet" onClick={() => void reload()}>Try again</Button>} />
        ) : (
          <EmptyState message="Nothing yet. What needs you and what was done will show up here." />
        )}
      </div>
    );
  }
  return (
    <ul className="gutter min-h-0 flex-1 overflow-auto">
      <AnimatePresence initial={false}>
        {lines.map(toNotice).map((said) => (
          <motion.li key={said.id} {...LIST_ITEM} className="border-t first:border-t-0">
            <Link href={withBusiness(said.page, said.slug)} onClick={onOpen} className="flex gap-3 px-3 py-3 hover:bg-subtle">
              <NotificationIcon tone={said.tone} />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="break-words text-base text-primary">{said.text}</span>
                <span className="num text-micro text-muted">{[dayTime(said.at), said.business].filter(Boolean).join(", ")}</span>
              </span>
            </Link>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
