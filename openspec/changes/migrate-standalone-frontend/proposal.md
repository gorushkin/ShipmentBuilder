# Proposal

## Why

The newer frontend lives in `S3/Web/shipment_builder`, while this repository has an older, divergent copy. This repository should carry the current standalone development application without the Manhattan embedding and packaging machinery.

## What Changes

- Replace the frontend and required development configuration with the source repository's current versions, treating that tree as authoritative over local uncommitted changes.
- **BREAKING** Remove the custom element entry point, host integration behavior, embedding tests, generated element assets, and `build:elements`.
- **BREAKING** Remove the production build command and production bundle configuration; retain the Vite development server, type checking, linting, formatting, and relevant tests.
- Update project documentation to describe the standalone workflow and current frontend behavior.

## Capabilities

### New Capabilities

- `standalone-frontend`: Launch and exercise the shipment interface in the Vite development server without an external host.

### Modified Capabilities

None.

## Impact

`src/`, `public/`, frontend configuration, package manifest and lockfile, browser tests, README and development documentation. The former Manhattan custom element and build outputs are removed from the supported workflow.
