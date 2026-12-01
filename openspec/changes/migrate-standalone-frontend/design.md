# Design

## Context

The source tree has newer frontend workflows and a dual standalone/embedded entry architecture. The target has an older divergent frontend and uncommitted changes. The source is authoritative for overlapping frontend files.

## Goals / Non-Goals

**Goals:** Preserve the source's standalone UI and development tooling, with one application entry and no host-specific runtime path.

**Non-Goals:** Deploy a production bundle, connect a real business backend, or preserve the target's divergent frontend edits.

## Decisions

- Copy source `src/`, `public/`, and required tooling configuration as a coherent snapshot. This avoids mixing incompatible orchestrator and UI versions. Keep this repository's OpenSpec history and project-specific records.
- Collapse the dual entry architecture to the standalone entry. Keep the application context and portal ownership needed by dialogs and keyboard input, but remove the embedded flag, custom element entry, host asset resolver, and host authorization branch.
- Keep Vite for development and tests. Remove `build`, `build:elements`, preview, element bundling configuration, and embedding test harness. Keep TypeScript checking as a separate script.
- Replace integration instructions with concise standalone setup and testing guidance. Preserve domain architecture documents as reference where relevant, while removing obsolete host integration claims from active docs.

## Risks / Trade-offs

- [Source UI depends on shared integration modules] → Retain generic context, mounting, and portal behavior while deleting only host-specific branches.
- [Source and target differ in formatting and code] → Copy the source coherently and verify with type checking, lint, unit tests, and a standalone browser run.
- [Local credentials exist in source] → Copy only the example env file, never `.env.development.local`.

## Migration Plan

1. Copy the source frontend and required configuration into the target.
2. Remove embedding and build code, scripts, tests, outputs, and references.
3. Run development checks and inspect the standalone page.
