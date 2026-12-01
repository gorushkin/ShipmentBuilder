# Spec Delta

## Purpose

Defines how the shipment interface runs as a standalone development application, including its initial session and browser resources.

## ADDED Requirements

### Requirement: Standalone startup
The application SHALL start from its page entry point in a development browser without requiring a host application or custom element registration.

#### Scenario: Open development URL
- **WHEN** a user opens the Vite development URL
- **THEN** the shipment interface appears and starts its initial order session

### Requirement: Local resources
The standalone interface SHALL load its command configuration and visual resources from the development server.

#### Scenario: Open interface with local assets
- **WHEN** the interface starts
- **THEN** command configuration and required assets resolve without a host-provided asset path

### Requirement: No production packaging workflow
The project SHALL expose no supported production or external-host bundle command.

#### Scenario: Inspect project commands
- **WHEN** a developer inspects the package scripts
- **THEN** neither `build` nor `build:elements` is offered
