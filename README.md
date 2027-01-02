# NewsFlux

NewsFlux is an editorial reader for RSS news. It gives unread stories a clearer Home and a focused
reading view, with Miniflux as the source of truth for feeds, folders and read/saved state. It is a
selectively maintained fork of the upstream ReactFlux project; the upstream history and MIT license
attribution are preserved (see [LICENSE](LICENSE)).

## What it is

- A Home with Highlights and Latest. Saved stories can inform source and folder affinity for the
  secondary lists; the lead story stays freshness-driven.
- A focused reader, and Column, Card, List and Editorial list layouts. Editorial is the default
  layout; the theme is designed for dark first and follows the system appearance until changed.
- The interface in English and Portuguese (`en-US` and `pt-BR`), following the browser or device
  language until one is chosen.
- iPhone and Galaxy Fold apps (version 1.5.23) that wrap the same web app, with home-screen widgets
  and a share sheet.
- Search over every story, read ones too; saved views; mutes; highlights and notes; offline reading;
  and opt-in cross-device sync of your choices.

## Requirements

- A Miniflux server running version 2.3.2 or newer.
- For local development, Node.js 22.22 or newer and pnpm 11.21.0.

## Run it

Clone this repository, install the locked dependencies and start Vite:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Vite serves the app on port 3000 by default. Connect it to your Miniflux server after it starts.

For a production build and a local preview:

```bash
pnpm run build
pnpm run preview
```

The repository `Dockerfile` builds and serves a local image on port 2000:

```bash
docker build -t newsflux:local .
docker run --rm -p 2000:2000 newsflux:local
```

## Test it

```bash
pnpm test             # unit tests (src, scripts, ops, research)
npx eslint <files>    # lint the changed files
npx prettier --check <files>
npm run -s knip:check # unused-code gate
```

The end-to-end suite runs with Playwright against local mock servers; the exact commands are in
[`docs/qa/E2E.md`](docs/qa/E2E.md).

## Screenshots

The checked-in screenshot assets are inherited from the upstream project and do not show the current
NewsFlux interface. They are omitted here until verified NewsFlux screenshots are available.

## License

MIT. The upstream copyright notice is preserved in [LICENSE](LICENSE).
