import { createDemoData, createLargeDemoData } from '@/domain/shipment/demo-data';
import { ShipmentDataStore } from '@/domain/shipment/shipment-data-store';
import { ActionHistoryStore } from '@/features/action-history';
import type { AlertService } from '@/features/application-alerts';
import { KeyboardManager } from '@/features/keyboard-input/keyboard-manager';
import { BarcodeInputAdapter, BarcodeResolver } from '@/features/scan-machine';
import { ShipmentStateMachine } from '@/features/state-machine/legacy';

import { ScannerWorkflowOrchestrator } from './scanner-workflow-orchestrator';

function createCurrentDemoData() {
    const scenario = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('scenario');
    return scenario === 'large' ? createLargeDemoData() : createDemoData();
}

export function createShipmentRuntime(alerts: AlertService) {
    const shipmentDemoData = createCurrentDemoData();
    const scanMachine = new ShipmentStateMachine();
    const shipmentDataStore = new ShipmentDataStore();
    const scannerWorkflowOrchestrator = new ScannerWorkflowOrchestrator(
        scanMachine,
        shipmentDataStore,
        () => Promise.resolve(shipmentDemoData),
        alerts,
        new ActionHistoryStore()
    );
    const barcodeInputAdapter = new BarcodeInputAdapter(
        new BarcodeResolver(() => shipmentDataStore.data),
        scannerWorkflowOrchestrator
    );
    const keyboard = new KeyboardManager({
        onError: () =>
            alerts.publish({
                code: 'keyboard-handler-error',
                message: 'Не удалось выполнить действие клавиатуры',
                type: 'error',
            }),
    });
    return {
        barcodeInputAdapter,
        keyboard,
        scanMachine,
        scannerWorkflowOrchestrator,
        shipmentDataStore,
    };
}
