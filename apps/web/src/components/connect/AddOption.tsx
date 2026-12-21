"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { parseOption, type Cell } from "@/lib/connectDraft";
import type { ColumnProfile } from "@/lib/api/types";

/** Adds an option value the sample rows did not show. */
export function AddOption({ column, onAdd }: { column: ColumnProfile; onAdd: (value: Cell) => void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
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
        aria-label={`Another option for ${column.name}`}
        aria-invalid={bad || undefined}
        placeholder="Another option"
        className="w-badge"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setBad(false);
        }}
      />
      <Button type="submit" variant="ghost">
        Add option
      </Button>
      {bad ? <span className="text-dense text-critical">Enter a number.</span> : null}
    </form>
  );
}
