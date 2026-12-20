# Contributing to Omnory

Thanks for your interest in Omnory! Issues and pull requests are welcome in English, Portuguese or Spanish.

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ground rules

- **Discuss first for anything big.** Open an issue before starting a new feature, a large refactor or anything that changes the data format, privacy guarantees or the core UX. Small fixes can go straight to a pull request.
- **One topic per pull request.** Small, focused pull requests are reviewed faster.
- **All changes go through pull requests to `main`.** Only the maintainers merge, and every pull request needs a green CI and an approving review.
- **Never commit secrets, real user data or keys.** Use `packages/test-fixtures` for sample data.
- **Security issues are reported privately**, as described in [SECURITY.md](SECURITY.md), never in public issues.
- **No telemetry, analytics or new network requests in local mode.** Local mode must keep working fully offline.
- **Features that run on the device stay free.** Do not add paywalls or license checks to the client.

## Development setup

```bash
corepack enable
pnpm install
pnpm dev                 # web app
pnpm desktop:dev         # desktop app (needs Rust and the Tauri prerequisites)
pnpm services:up         # Postgres, Valkey and S3 in Docker, for the API, sync and e2e tests
```

See the [README](README.md) for running the sync server locally.

## Code guidelines

1. Changes to privacy guarantees, the data format or the core UX must be discussed in an issue first, with the alternatives considered and a way to revert.
2. Keep the layers: `domain` imports nothing from UI or platform code; the UI talks to data only through `application` and its ports.
3. Discriminated types, Zod validation at boundaries, typed errors (`DomainError`), no `any`. Comments explain reasons and invariants, not the obvious.
4. All UI text goes through `i18n` (pt-BR and en-US), without grammatical string concatenation.
5. In the API: SQL only in `repositories/`, rules only in `services/`, HTTP only in `controllers/` and `routes/`. Each resource has its own folder, like `controllers/user/user.controller.ts`, with lowercase kebab-case names.
6. Visual changes must work in light, dark and high-contrast themes, with keyboard only and at narrow widths.

## Before opening a pull request

```bash
pnpm check               # format, types, lint, unit tests and builds
pnpm test:e2e            # end-to-end tests (needs `pnpm services:up` and `pnpm build:e2e`)
pnpm rust:check          # only if you touched Rust
```

Visual changes need screenshots or a short video in the pull request (`SCREENSHOTS=1 pnpm test:e2e screenshots`).

## Commits and sign-off

Write small commits with descriptive messages. Every commit must be signed off under the [Developer Certificate of Origin](https://developercertificate.org/), which certifies that you wrote the change or have the right to submit it under the project license:

```bash
git commit -s -m "Describe the change"
```

This adds a `Signed-off-by: Your Name <you@example.com>` line to the commit.

## License

By contributing, you agree that your contributions are licensed under the [AGPL-3.0](LICENSE), the same license as the project.
