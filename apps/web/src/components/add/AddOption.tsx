"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { parseOption, type Cell } from "@/lib/connectDraft";
import type { ColumnProfile } from "@/lib/api/types";

/** Adds a choice the sample rows did not show. */
export function AddOption({ column, onAdd }: { column: ColumnProfile; onAdd: (value: Cell) => void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const note = useId();
  return (
    <form
      className="flex items-center gap-2 pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === "") return;
        const value = parseOption(column.kind, text);
        setBad(value === null);
        if (value === null) return;
        onAdd(value);
        setText("");
      }}
    >
      <Input
        aria-label={`Another choice for ${column.name}`}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? note : undefined}
        placeholder="Another choice"
        className="w-badge"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setBad(false);
        }}
      />
      <Button type="submit" variant="ghost">
        Add choice
      </Button>
      {bad ? <span id={note} role="alert" className="text-dense text-critical">Enter a number.</span> : null}
    </form>
  );
}
