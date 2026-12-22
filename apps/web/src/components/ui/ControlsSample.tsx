"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Button, type ButtonVariant } from "./Button";
import { Card } from "./Card";
import { CardRow } from "./CardRow";
import { Checkbox } from "./Checkbox";
import { Chip } from "./Chip";
import { CountBadge } from "./CountBadge";
import { DataCell, DataRow, DataTable } from "./DataTable";
import { Disclosure } from "./Disclosure";
import { EmptyState } from "./EmptyState";
import { ErrorNote } from "./ErrorNote";
import { Field } from "./Field";
import { FileDrop } from "./FileDrop";
import { Input } from "./Input";
import { Kbd } from "./Kbd";
import { KeyValue, KeyValueList } from "./KeyValue";
import { Modal } from "./Modal";
import { Note } from "./Note";
import { PageHeader } from "./PageHeader";
import { Pill } from "./Pill";
import { Popover } from "./Popover";
import { ProgressBar } from "./ProgressBar";
import { Radio } from "./Radio";
import { Section } from "./Section";
import { SegmentedControl } from "./SegmentedControl";
import { Select } from "./Select";
import { Skeleton } from "./Skeleton";
import { Switch } from "./Switch";
import { Tabs } from "./Tabs";
import { Textarea } from "./Textarea";

const VARIANTS: ButtonVariant[] = ["primary", "quiet", "ghost", "outline-warn", "danger"];
const TONES = ["neutral", "warn", "critical", "safe"] as const;
const CHIPS = ["muted", "warn", "critical", "safe", "accent"] as const;
const OPTIONS = [
  { value: "one", label: "First choice" },
  { value: "two", label: "Second choice" },
] as const;
const nothing = () => undefined;

/** Every control in its states, for looking at. Hover, focus and pressed come from the pointer and the Tab key. */
export function ControlsSample() {
  const [choice, setChoice] = useState<"one" | "two">("one");
  const [on, setOn] = useState(true);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<"dialog" | "drawer" | "sheet" | null>(null);
  return (
    <Section title="Controls" line="Each control at rest, unavailable, waiting and wrong.">
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex flex-wrap items-center gap-2">
          <Button variant={variant}>{variant}</Button>
          <Button variant={variant} icon={Plus}>
            With an icon
          </Button>
          <Button variant={variant} disabled aria-describedby="why-unavailable">
            Unavailable
          </Button>
          <Button variant={variant} pending>
            Waiting
          </Button>
        </div>
      ))}
      <p id="why-unavailable" className="text-dense text-muted">
        Unavailable: why it cannot be used is written beside the button.
      </p>
      <PageHeader title="Page title" question="The question this page answers." actions={<Button variant="quiet">An action</Button>} />
      <CardRow columns={3}>
        <Card>
          <Field label="At rest" hint="What it must have." />
          <Field label="Wrong" defaultValue="name" error="Enter an email address, like name@example.com." />
          <Field label="Unavailable" defaultValue="Kept as it is" disabled />
          <Input aria-label="Empty" placeholder="Placeholder" />
          <Input aria-label="Read only" defaultValue="Read only, to be copied" readOnly />
          <Textarea aria-label="Longer text" placeholder="Longer text" />
          <Textarea aria-label="Wrong longer text" aria-invalid defaultValue="Too short" />
          <Textarea aria-label="Unavailable longer text" defaultValue="Kept as it is" disabled />
          <Select label="Choose" options={OPTIONS} value={choice} onChange={setChoice} />
          <Select label="Unavailable choice" options={OPTIONS} value={choice} onChange={setChoice} disabled />
        </Card>
        <Card>
          <Checkbox checked={on} onChange={setOn}>
            Ticked or not
          </Checkbox>
          <Checkbox checked={false} mixed onChange={setOn}>
            Some of them
          </Checkbox>
          <Checkbox checked disabled onChange={nothing}>
            Unavailable
          </Checkbox>
          <Radio name="sample" checked={choice === "one"} onChange={() => setChoice("one")}>
            First
          </Radio>
          <Radio name="sample" checked={choice === "two"} onChange={() => setChoice("two")}>
            Second
          </Radio>
          <Radio name="sample-off" checked disabled onChange={nothing}>
            Unavailable
          </Radio>
          <Switch checked={on} onChange={setOn}>
            On or off
          </Switch>
          <Switch checked={false} disabled onChange={nothing}>
            Off and unavailable
          </Switch>
          <Switch checked disabled onChange={nothing}>
            On and unavailable
          </Switch>
          <SegmentedControl label="Which" options={OPTIONS} value={choice} onChange={setChoice} />
          <SegmentedControl label="Unavailable choice of two" options={OPTIONS} value={choice} onChange={setChoice} disabled />
          <Tabs label="Parts" items={OPTIONS} value={choice} onChange={setChoice} />
        </Card>
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            {CHIPS.map((tone) => (
              <Chip key={tone} tone={tone}>
                Chip {tone}
              </Chip>
            ))}
            {TONES.map((tone) => (
              <Pill key={tone} tone={tone}>
                Pill {tone}
              </Pill>
            ))}
            <Pill tone="safe" dot="safe">
              Running
            </Pill>
            <CountBadge count={3} />
            <Kbd>Enter</Kbd>
          </div>
          {TONES.map((tone) => (
            <ProgressBar key={tone} value={0.6} tone={tone} label={`Sample progress, ${tone}`} />
          ))}
          {TONES.map((tone) => (
            <Note key={tone} tone={tone} title={`Note, ${tone}`}>
              What it means and what to do.
            </Note>
          ))}
          <ErrorNote error={{ status: 500, detail: "The service could not answer.", retryAfterS: null }} />
          <EmptyState message="Nothing yet. What will fill this is said here." action={<Button variant="quiet">One action</Button>} />
          <Skeleton />
          <div className="flex gap-2">
            <Popover open={menu} onClose={() => setMenu(false)} trigger={<Button variant="quiet" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</Button>}>
              <Button onClick={() => setMenu(false)}>A menu wider than its button</Button>
            </Popover>
            {(["dialog", "drawer", "sheet"] as const).map((kind) => (
              <Button key={kind} variant="quiet" onClick={() => setDialog(kind)}>
                Open {kind}
              </Button>
            ))}
          </div>
          <Modal open={dialog !== null} onClose={() => setDialog(null)} title={`A ${dialog ?? "dialog"}`} isDrawer={dialog === "drawer"} isSheet={dialog === "sheet"}>
            <p className="text-base text-secondary">One thing to decide.</p>
          </Modal>
          <Button onClick={() => setOn(!on)} aria-expanded={on}>
            Open or close
          </Button>
          <Disclosure open={on}>
            <p className="text-base text-secondary">What was behind the closed line.</p>
          </Disclosure>
        </Card>
      </CardRow>
      <CardRow>
        <Card>
          <DataTable caption="Sample rows" columns={[{ key: "name", label: "Order" }, { key: "money", label: "At stake", align: "right" }, { key: "do", label: "Do", align: "right" }]} >
            {Array.from({ length: 20 }, (_, index) => index + 1).map((row) => (
              <DataRow key={row}>
                <DataCell>Order {row}</DataCell>
                <DataCell align="right">${row * 128}</DataCell>
                <DataCell align="right">
                  <Button variant="quiet">Approve</Button>
                </DataCell>
              </DataRow>
            ))}
          </DataTable>
          <KeyValueList>
            <KeyValue name="device_age" masked>
              12
            </KeyValue>
          </KeyValueList>
        </Card>
        <div className="flex flex-col gap-4">
          <FileDrop accept=".csv" label="Drop a file here or choose one" onFile={nothing}>
            <span className="text-dense text-muted">CSV only.</span>
          </FileDrop>
          <FileDrop accept=".csv" label="Unavailable" onFile={nothing} disabled>
            <span className="text-dense text-muted">Why is said here.</span>
          </FileDrop>
          <FileDrop accept=".csv" label="Reading the file" onFile={nothing} pending>
            <span className="text-dense text-muted">A moment.</span>
          </FileDrop>
        </div>
      </CardRow>
    </Section>
  );
}
