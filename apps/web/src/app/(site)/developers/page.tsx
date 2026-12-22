import type { Metadata } from "next";
import { Article } from "@/components/site/Article";
import { Section } from "@/components/ui/Section";
import spec from "@/lib/api/openapi.json";
import { siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/developers");

const ROUTES = Object.entries(spec.paths).flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`));

export default function Page() {
  return (
    <Article path="/developers">
      <Section title="Run it" line="It needs uv and Podman or Docker. The source is under the Apache 2.0 licence.">
        <pre className="overflow-x-auto font-mono text-dense">{"make verify-phase0\nmake seed-check\nmake dev"}</pre>
        <p className="max-w-prose text-base">The app opens at http://localhost:3000 and the API at http://localhost:8000. The README says what needs a key.</p>
      </Section>
      <Section title="The API" line={`${ROUTES.length} calls, generated from the API's own description.`}>
        <ul className="font-mono text-dense">
          {ROUTES.map((route) => (
            <li key={route} className="break-all border-t py-1">
              {route}
            </li>
          ))}
        </ul>
      </Section>
    </Article>
  );
}
