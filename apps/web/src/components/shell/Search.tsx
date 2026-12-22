"use client";

import { LogIn, LogOut, Search as SearchIcon, SunMoon, Table, Users, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Kbd } from "@/components/ui/Kbd";
import { Modal } from "@/components/ui/Modal";
import { useCommandKey } from "@/hooks/useCommandKey";
import { useSignOut } from "@/hooks/useAuth";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import { businessName } from "@/lib/businessName";
import { cn } from "@/lib/cn";
import { findGroups } from "@/lib/find";
import { rowName } from "@/lib/labels";
import { PAGES, pageName, withBusiness } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { useTheme } from "@/state/theme";
import { useWorkspace } from "@/state/workspace";
import { PAGE_ICONS } from "./Menu";
import { useWords } from "./useWords";
import { workspaceIcon } from "./workspaceIcon";

interface Entry {
  label: string;
  group: string;
  icon: LucideIcon;
  run: () => void;
}

/** ⌘K: pages, the loaded orders (patients, jobs) by number, businesses and actions, under headings. */
export function Search() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const router = useRouter();
  const words = useWords();
  const { workspaces, activeSlug, setActiveSlug } = useWorkspace();
  const { decisions } = useStream().state;
  // The orders as they were on opening: the highlight is a place in the list, and new ones must not move it.
  const [orderList, setOrderList] = useState(decisions);
  const { toggle } = useTheme();
  const { data: me } = useAccount();
  const signOut = useSignOut();

  const show = () => {
    setQuery("");
    setAt(0);
    setOrderList(decisions);
    setOpen(true);
  };
  useCommandKey(show);
  const box = useFocusOnOpen<HTMLDivElement>(open);

  const go = (path: string) => router.push(withBusiness(path, activeSlug));
  const many = words.noun.many;
  const orders = many.charAt(0).toUpperCase() + many.slice(1);
  const entries: Entry[] = [
    ...PAGES.map((page) => ({ label: pageName(page, many), group: "Pages", icon: PAGE_ICONS[page.path] ?? Table, run: () => go(page.path) })),
    // shortcut: only the orders this page has loaded; needs a search address once a business holds more.
    ...orderList.map((decision) => ({ label: rowName(words, decision.external_row_id), group: orders, icon: Table, run: () => go(`/app/orders?order=${encodeURIComponent(decision.id)}`) })),
    ...workspaces.map((workspace) => ({ label: businessName(workspace), group: "Businesses", icon: workspaceIcon(workspace.industry_template), run: () => setActiveSlug(workspace.slug) })),
    { label: "Switch between light and dark", group: "Actions", icon: SunMoon, run: () => toggle() },
    me?.user
      ? { label: "Sign out", group: "Actions", icon: LogOut, run: () => void signOut.run() }
      : { label: "Sign in", group: "Actions", icon: LogIn, run: () => router.push("/signin") },
    ...(me?.user ? [] : [{ label: "Try a ready-made team", group: "Actions", icon: Users, run: () => router.push("/signin") }]),
  ];
  const groups = findGroups(entries, query, ["Pages", orders, "Businesses", "Actions"]);
  // The arrow keys walk the list as it is shown, so the order comes from the groups.
  const shown = groups.flatMap((found) => found.items);
  const pick = (entry: Entry | undefined) => {
    if (!entry) return;
    setOpen(false);
    entry.run();
  };

  return (
    <>
      <Button variant="ghost" aria-label="Search or jump to" aria-keyshortcuts="Meta+K Control+K" onClick={show} className="max-md:min-w-touch">
        <Icon as={SearchIcon} />
        <span className="hidden lg:inline">Search or jump to…</span>
        <span className="hidden lg:inline">
          <Kbd>⌘K</Kbd>
        </span>
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Search or jump to" isBare className="mt-24 max-w-search max-md:mt-4">
        {/* Never taller than the window below its top: only the results give way and scroll. */}
        <div ref={box} className="flex max-h-search flex-col">
          <div className="flex shrink-0 items-center gap-3 border-b px-4 text-muted">
            <Icon as={SearchIcon} />
            <input
              role="combobox"
              aria-label={`Search ${many}, pages, businesses and actions`}
              aria-expanded="true"
              aria-controls="search-results"
              aria-activedescendant={shown[at] ? `search-${at}` : undefined}
              placeholder={`Search ${many}, pages, businesses`}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setAt(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const next = (at + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(shown.length, 1);
                  setAt(next);
                  document.getElementById(`search-${next}`)?.scrollIntoView({ block: "nearest" });
                }
                if (event.key === "Enter") pick(shown[at]);
              }}
              className="h-bar min-w-0 flex-1 bg-transparent text-base text-primary placeholder:text-muted focus-visible:outline-none"
            />
            {/* A phone has no Escape key, and a screen reader cannot reach the dimmed page. */}
            <Button variant="ghost" icon={X} aria-label="Close" onClick={() => setOpen(false)} className="-mr-2 md:hidden" />
          </div>
          <div id="search-results" role="listbox" aria-label="Results" className="gutter max-h-notify min-h-0 flex-1 overflow-y-auto p-2">
            {groups.map((found) => (
              <div key={found.group} role="group" aria-label={found.group}>
                <p aria-hidden className="px-2 pt-2 text-micro text-muted">
                  {found.group}
                </p>
                {found.items.map((entry) => {
                  const index = shown.indexOf(entry);
                  return (
                    <div
                      key={index}
                      id={`search-${index}`}
                      role="option"
                      aria-selected={index === at}
                      onClick={() => pick(entry)}
                      onPointerMove={() => setAt(index)}
                      className={cn("flex min-h-row cursor-pointer scroll-my-8 items-center gap-3 rounded-sm px-2 text-base text-primary max-md:min-h-touch", index === at && "bg-accent-soft")}
                    >
                      <Icon as={entry.icon} className="text-secondary" />
                      <span className="min-w-0 truncate" title={entry.label}>
                        {entry.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
            {shown.length === 0 ? <p className="p-2 text-base text-secondary">Nothing by that name.</p> : null}
          </div>
          <p aria-hidden className="flex shrink-0 items-center gap-4 border-t px-4 py-2 text-micro text-muted max-md:hidden">
            <span>
              <Kbd>↑</Kbd> <Kbd>↓</Kbd> move
            </span>
            <span>
              <Kbd>Enter</Kbd> open
            </span>
            <span>
              <Kbd>Esc</Kbd> close
            </span>
          </p>
        </div>
      </Modal>
    </>
  );
}
