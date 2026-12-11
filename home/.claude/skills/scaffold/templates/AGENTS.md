# {{PROJECT_TITLE}}

## Development

Use pnpm. `pnpm dev` starts the app at its own HTTPS address, `https://<repo>.localhost`, through the shared `localhost-dev` proxy from dotfiles; `pnpm dev:url` prints it. `pnpm dev:app` runs the plain Vite server on port 5179 without the proxy. Before finishing a change, run `pnpm typecheck`, `pnpm test run` and `pnpm format`; `pnpm test:all` also runs the Playwright checks. Follow the shared `code-style`, `app-design` and `mobile-pwa` skills.

## Task tracking

This repository uses beads (`bd`). Run `bd prime` for task-tracking context.
