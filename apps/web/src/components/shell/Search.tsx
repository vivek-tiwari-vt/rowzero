"use client";

import { Search as SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Kbd } from "@/components/ui/Kbd";
import { Modal } from "@/components/ui/Modal";
import { useCommandKey } from "@/hooks/useCommandKey";
import { useSignOut } from "@/hooks/useAuth";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import { businessName } from "@/lib/businessName";
import { cn } from "@/lib/cn";
import { find } from "@/lib/find";
import { rowName } from "@/lib/labels";
import { PAGES, pageName, withBusiness } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { useTheme } from "@/state/theme";
import { useWorkspace } from "@/state/workspace";
import { useWords } from "./useWords";

interface Entry {
  label: string;
  /** "Page", "Business", "Action" or what this business calls a row. */
  kind: string;
  run: () => void;
}

/** ⌘K: pages, businesses, actions, and the loaded orders (patients, jobs) by number. */
export function Search() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const router = useRouter();
  const words = useWords();
  const { workspaces, activeSlug, setActiveSlug } = useWorkspace();
  const { decisions } = useStream().state;
  const { toggle } = useTheme();
  const { data: me } = useAccount();
  const signOut = useSignOut();

  const show = () => {
    setQuery("");
    setAt(0);
    setOpen(true);
  };
  useCommandKey(show);
  const box = useFocusOnOpen<HTMLDivElement>(open);

  const go = (path: string) => router.push(withBusiness(path, activeSlug));
  const entries: Entry[] = [
    ...PAGES.map((page) => ({ label: pageName(page, words.noun.many), kind: "Page" as const, run: () => go(page.path) })),
    ...workspaces.map((workspace) => ({ label: businessName(workspace), kind: "Business", run: () => setActiveSlug(workspace.slug) })),
    { label: "Switch between light and dark", kind: "Action" as const, run: () => toggle() },
    me?.user
      ? { label: "Sign out", kind: "Action" as const, run: () => void signOut.run() }
      : { label: "Sign in", kind: "Action" as const, run: () => router.push("/signin") },
    ...(me?.user ? [] : [{ label: "Try a ready-made team", kind: "Action" as const, run: () => router.push("/signin") }]),
    // shortcut: only the orders this page has loaded; needs a search address once a business holds more.
    ...decisions.map((decision) => ({ label: rowName(words, decision.external_row_id), kind: words.noun.id, run: () => go(`/app/orders?order=${encodeURIComponent(decision.id)}`) })),
  ];
  const shown = find(entries, query);
  const pick = (entry: Entry | undefined) => {
    if (!entry) return;
    setOpen(false);
    entry.run();
  };

  return (
    <>
      <Button variant="ghost" aria-label="Search or jump to" aria-keyshortcuts="Meta+K Control+K" onClick={show} className="max-md:min-h-touch max-md:min-w-touch">
        <Icon as={SearchIcon} />
        <span className="hidden lg:inline">Search or jump to…</span>
        <span className="hidden lg:inline">
          <Kbd>⌘K</Kbd>
        </span>
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Search or jump to">
        <div ref={box}>
          <Input
            role="combobox"
            aria-label={`Search pages, businesses, actions and ${words.noun.many}`}
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={shown[at] ? `search-${at}` : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setAt(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                setAt((current) => (current + step + shown.length) % Math.max(shown.length, 1));
              }
              if (event.key === "Enter") pick(shown[at]);
            }}
          />
        </div>
        <ul id="search-results" role="listbox" aria-label="Results" className="flex flex-col">
          {shown.map((entry, index) => (
            <li
              key={`${entry.kind}${entry.label}${index}`}
              id={`search-${index}`}
              role="option"
              aria-selected={index === at}
              onClick={() => pick(entry)}
              onPointerMove={() => setAt(index)}
              className={cn("flex min-h-row cursor-pointer items-center justify-between gap-4 rounded-md px-2 text-base text-primary", index === at && "bg-accent-soft")}
            >
              <span className="min-w-0 truncate">{entry.label}</span>
              <span className={cn("text-dense", index === at ? "text-secondary" : "text-muted")}>{entry.kind}</span>
            </li>
          ))}
        </ul>
        {shown.length === 0 ? <p className="text-base text-secondary">Nothing by that name.</p> : null}
      </Modal>
    </>
  );
}
