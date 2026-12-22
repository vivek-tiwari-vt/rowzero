import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

/** What arrived while someone reads further down a list; a press shows it. */
export function NewOnes({ count, noun, onShow, className }: { count: number; noun: { one: string; many: string }; onShow: () => void; className?: string }) {
  return (
    <Button variant="quiet" className={cn("bg-elevated shadow-float", className)} onClick={onShow}>
      {count} new {count === 1 ? noun.one : noun.many}
    </Button>
  );
}
