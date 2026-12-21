"use client";

import { Kbd } from "@/components/ui/Kbd";
import { Modal } from "@/components/ui/Modal";
import { SHORTCUTS } from "@/lib/shortcuts";

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts">
      <dl className="flex flex-col gap-2">
        {SHORTCUTS.map((shortcut) => (
          <div key={shortcut.action} className="flex items-center justify-between gap-4">
            <dt className="text-base text-secondary">{shortcut.action}</dt>
            <dd className="flex gap-1">
              {shortcut.keys.map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-dense text-muted">Shortcuts do nothing while you type in a field.</p>
    </Modal>
  );
}
