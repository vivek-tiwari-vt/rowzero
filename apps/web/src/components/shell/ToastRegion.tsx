"use client";

import { Toast } from "@/components/ui/Toast";
import { useToast } from "@/state/toast";

export function ToastRegion() {
  const { items, remove } = useToast();
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
      {items.map((item) => (
        <Toast key={item.id} tone={item.tone} onDone={() => remove(item.id)}>
          {item.message}
        </Toast>
      ))}
    </div>
  );
}
