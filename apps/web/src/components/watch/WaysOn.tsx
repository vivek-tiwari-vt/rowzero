import { ButtonLink } from "@/components/ui/Button";

/** After the ending: where to go from here. */
export function WaysOn({ isDone }: { isDone: boolean }) {
  return (
    <>
      <ButtonLink href="/app" variant={isDone ? "primary" : "quiet"}>
        Open the app
      </ButtonLink>
      <ButtonLink href="/#who">Try another business</ButtonLink>
      <ButtonLink href="/app/add">Make your own</ButtonLink>
    </>
  );
}
