# Repository Guidelines

## Project Structure & Module Organization

This repository contains a local-first browser extension built with WXT, React, and TypeScript. Browser entry points live in `entrypoints/`: `background.ts` configures background behavior, while `popup/` and `sidepanel/` contain their own React applications. Individual utilities belong in `entrypoints/sidepanel/tools/`. Reusable state, storage, types, transforms, and UI components live in `shared/`. Keep global Tailwind styles in `assets/global.css` and static extension icons in `public/icon/`. Generated `.wxt/` and `.output/` directories must not be committed.

## Build, Test, and Development Commands

Use pnpm and keep `pnpm-lock.yaml` synchronized with dependency changes.

- `pnpm dev`: start WXT development mode for Chromium browsers.
- `pnpm dev:firefox`: start development mode for Firefox.
- `pnpm compile`: type-check the project without emitting files.
- `pnpm lint`: run ESLint; `pnpm format` / `pnpm format:check`: apply or verify Prettier formatting.
- `pnpm test`: run the Vitest suite once; `pnpm test:coverage`: run it with coverage thresholds enforced.
- `pnpm build` or `pnpm build:firefox`: create production extension builds.
- `pnpm zip` or `pnpm zip:firefox`: package builds for distribution.

## Coding Style & Naming Conventions

Write ES modules with TypeScript and React function components. Follow the existing two-space indentation, single quotes, and semicolon style. Name components and component files in PascalCase (`JsonTool.tsx`), hooks with a `use` prefix (`useAppState.ts`), and functions/variables in camelCase. Prefer the `@/shared/...` alias for shared imports. Keep tool identifiers consistent with the `ToolId` union and `shared/tools.ts`. ESLint (`eslint.config.js`) and Prettier are configured — run `pnpm lint` and `pnpm compile` before submitting.

## Testing Guidelines

Vitest is the test runner. Place focused unit tests beside their modules using `*.test.ts`, as in `shared/transforms.test.ts`. Organize behavior with `describe` and `it`, cover valid inputs and failure cases, and avoid browser APIs in pure utility tests. Coverage thresholds are enforced in `vitest.config.ts` (checked via `pnpm test:coverage`); add regression tests for changed transforms, persistence logic, and other shared behavior.

## Commit & Pull Request Guidelines

Git history is unavailable in this checkout. Use concise, imperative commit subjects, optionally scoped, such as `feat(sidepanel): add hash generator` or `fix(storage): preserve recent tools`. Keep commits focused. Pull requests should explain the user-visible change, list verification commands, link relevant issues, and include screenshots or recordings for popup or side-panel UI changes. Note changes to extension permissions explicitly.

## Security & Privacy

Maintain the extension's local-first design: do not add telemetry, accounts, or remote data transfer without explicit discussion. Request only necessary permissions in `wxt.config.ts`, and never commit secrets or user-exported snippet data.
