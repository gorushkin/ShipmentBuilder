import type { WorkflowCommand } from './commands';

export type ScanSourceContext =
    { containerId: string; kind: 'container' } | { kind: 'none' } | { kind: 'product'; productId: string };
export type ScanSelection =
    { containerId: string; kind: 'container' } | { containerId?: string; kind: 'product'; productId: string };
export type ScanFeedback = { kind: 'error' | 'info' | 'processing'; message: string };
export type ScanIssue = {
    code: 'barcode-ambiguous' | 'barcode-unrecognized';
    message: 'ШК неоднозначен' | 'ШК не распознан';
    type: 'error';
};
export type ScanErrorCode =
    'container-not-found' | 'product-not-found' | 'product-not-in-container' | 'transport-place-not-found';
export type ResolvedScanEvent =
    | { containerId: string; type: 'container-scanned' }
    | { productId: string; type: 'product-scanned' }
    | { command: WorkflowCommand; type: 'command-scanned' }
    | { transportPlaceId: string; type: 'transport-place-scanned' };
