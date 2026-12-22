"use client";

import { useRouter } from "next/navigation";
import { withBusiness } from "@/lib/pages";
import { useFeed } from "@/state/feed";
import { ToastStack } from "./ToastStack";
import { useNotices } from "./useNotices";

export function FeedToasts() {
  const { toasts, dismiss } = useFeed();
  const toNotice = useNotices();
  const router = useRouter();
  return (
    <ToastStack
      toasts={toasts.map(toNotice).map((said) => ({
        id: said.id,
        tone: said.tone,
        title: said.text,
        detail: said.business ?? "RowZero",
        action: { label: "Open", run: () => router.push(withBusiness(said.page, said.slug)) },
      }))}
      onDismiss={(id) => dismiss(String(id))}
    />
  );
}
