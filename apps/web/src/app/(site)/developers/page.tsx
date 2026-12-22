import type { Metadata } from "next";
import { ApiCalls } from "@/components/site/ApiCalls";
import { Article } from "@/components/site/Article";
import { RunIt } from "@/components/site/RunIt";
import { Section } from "@/components/ui/Section";
import spec from "@/lib/api/openapi.json";
import { siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/developers");

// Only each call's method goes to the browser.
const PATHS = Object.fromEntries(Object.entries(spec.paths).map(([path, methods]) => [path, Object.fromEntries(Object.keys(methods).map((method) => [method, true]))]));

export default function Page() {
  return (
    <Article path="/developers">
      <Section title="Run it" line="It needs uv and Podman or Docker. The source is under the Apache 2.0 licence.">
        <RunIt />
        <p className="max-w-prose text-base">The app opens at http://localhost:3000 and the API at http://localhost:8000. The README says what needs a key.</p>
      </Section>
      <ApiCalls paths={PATHS} />
    </Article>
  );
}
