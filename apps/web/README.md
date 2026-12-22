# RowZero web

Next.js 15 (App Router), React 19, strict TypeScript, Tailwind 3.4 on CSS-variable tokens. The look is `docs/03`.

## Folders (`src/`)
- `lib/` pure code, no React state: `api/` (`client.ts` is the only `fetch`, `schema.d.ts` is generated, `types.ts` aliases), `sse.ts`, `stream.ts` (reducer), `format.ts`, `engine.ts`, `ood.ts`, `cn.ts`. Tests sit beside the code (`*.test.ts`, Node's runner).
- `hooks/` the only place for effects and timers: `useWorkspaceStream`, `useAction`, `useShortcuts`, `useHealth`, `useDialog`, `useDismiss`.
- `state/` providers: `workspace` (list, `?ws=` slug, detail), `stream` (one shared live feed), `theme`, `toast`.
- `components/ui/` token-styled primitives. `components/shell/` the frame. `components/{results,proof,add}` and their neighbours hold one screen each.
- `app/` routes and `globals.css` (the only file with colour values besides `tailwind.config.ts`).

## Lint rules (`eslint.config.mjs`, zero warnings)
- No `fetch` outside `lib/api/client.ts`; `@/lib/api/client` only from `hooks/` and `state/`.
- No `useEffect`/`useLayoutEffect` in `components/` or `app/`: write a hook.
- No `setTimeout`/`setInterval` outside `hooks/useWorkspaceStream.ts`.
- No colour literals (`#hex`, `oklch(`, `rgb(`, `hsl(`) in code.
- Class bans in `components/` and `app/`: palette colours, gradients, blur, default shadows, radius above `lg`, `animate-*`, uppercase, tracking, italic, Tailwind text sizes, arbitrary colour/radius/size values.
- Layers: `lib` imports nothing above it; `hooks`/`state` not `components`/`app`; `ui` not shell or screens; screens not each other.
- No inline `eslint-disable` (ignored by config).

## Plugging in a screen
Edit only your folder (`components/<screen>/`) and its `app/<route>/page.tsx` stays a one-line import. Read data with `useWorkspace()` and `useStream()`, call the API through your own hook that wraps a `lib/api/client` function in `useAction`, build UI from `components/ui`. The theme is replaced, not extended: only the classes in `tailwind.config.ts` exist, anything else is silently not generated.

## Commands
`npm run dev | build | start | typecheck | lint | test | gen:api` (`gen:api` rebuilds `schema.d.ts` from `src/lib/api/openapi.json`, which the API test writes). The browser calls `/api/v1` on the web server, which passes it on to `API_PROXY_TARGET` (default `http://localhost:8000`, read when building). `SITE_URL` is the public address of the site, so the picture for shared links loads for others (default `http://localhost:3000`, read when building).
