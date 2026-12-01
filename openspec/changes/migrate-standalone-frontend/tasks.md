# Tasks

## 1. Source snapshot

- [x] 1.1 Copy the current source frontend, public resources, and required development configuration; verify copied files match the source before standalone adaptations.
- [x] 1.2 Reconcile package dependencies and lockfile, install them, and verify dependency resolution succeeds.

## 2. Standalone runtime

- [x] 2.1 Remove custom element and host-specific runtime, assets, authorization, and layout branches; verify TypeScript and relevant unit tests pass.
- [x] 2.2 Remove build and embedding scripts, configuration, test harness, and generated outputs; verify package scripts and repository searches contain no supported build or embedding path.
- [x] 2.3 Update standalone browser tests and active documentation; verify documented commands and browser scenario run.

## 3. Integration verification

- [x] 3.1 Run lint, type checking, and unit tests; inspect the standalone app at the Vite development URL and record any remaining limitations.
