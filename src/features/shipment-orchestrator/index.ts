import type { AlertService } from '@/features/application-alerts';

import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

export type { ApiCommandResult, ApiFailure, ApiResult, ResolvedBarcode, ShipmentWorkflowApi } from './api';
export { PseudoBackendAdapter } from './pseudo-backend-adapter';
export { ShipmentOrchestrator } from './shipment-orchestrator';

export function createShipmentOrchestrator(alerts: AlertService): ShipmentOrchestrator {
    return new ShipmentOrchestrator(new PseudoBackendAdapter(), alerts);
}
