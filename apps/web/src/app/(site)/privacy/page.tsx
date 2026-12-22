import type { Metadata } from "next";
import { Article } from "@/components/site/Article";
import { Section } from "@/components/ui/Section";
import { siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/privacy");

const PARTS = [
  ["What is hidden", "Email addresses, phone numbers, card numbers and social security numbers are replaced with a code before a row is stored or checked. The code cannot be turned back."],
  ["What is stored", "Your rows with those details hidden, what was decided about each, the examples you confirm and a record of each step. Passwords are stored only as a slow one-way hash."],
  ["How long", "The timed steps of each order are kept for up to 7 days and health checks for 30. Orders and examples stay until the business is deleted."],
  ["What is sent out", "When a Token Factory key is set, the AI that reads and writes on Nebius gets questions about stored rows. A photo or screenshot of a table that you upload is sent to it to be read, before anything can be hidden. A connected app gets the message you can read on the order. Without a key or a connection, nothing goes to them."],
  ["Cookies", "One to keep your visit or your sign-in. No tracking cookies and no analytics."],
  ["The demo", "The demo businesses, their buyers and their figures are made up. Everyone shares them, so do not type anything private into them."],
] as const;

export default function Page() {
  return (
    <Article path="/privacy">
      {PARTS.map(([title, line]) => (
        <Section key={title} title={title}>
          <p className="max-w-prose text-base">{line}</p>
        </Section>
      ))}
    </Article>
  );
}
