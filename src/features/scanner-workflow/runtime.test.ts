import { expect, it } from 'vitest';

import { noopAlertService } from '@/features/application-alerts';

import { createShipmentRuntime } from './runtime';

it('isolates machine, selection, operations and lifecycle between runtimes', async () => {
    const first = createShipmentRuntime(noopAlertService);
    const second = createShipmentRuntime(noopAlertService);
    first.scannerWorkflowOrchestrator.start();
    second.scannerWorkflowOrchestrator.start();
    await Promise.resolve();
    first.barcodeInputAdapter.submit('N00001');
    expect(first.scanMachine.state).toBe('ContainerSelected');
    expect(second.scanMachine.state).toBe('AwaitingScan');
    first.barcodeInputAdapter.submit('N00001');
    expect(first.shipmentDataStore.distributedUnits).toBe(15);
    expect(second.shipmentDataStore.distributedUnits).toBe(0);
    first.scannerWorkflowOrchestrator.dispose();
    second.barcodeInputAdapter.submit('10001');
    second.scannerWorkflowOrchestrator.selectSourceLine('L1');
    second.scannerWorkflowOrchestrator.command('request-transfer-quantity');
    expect(second.scanMachine.state).toBe('QuantityInput');
    expect(first.scanMachine.state).toBe('AwaitingScan');
    second.scannerWorkflowOrchestrator.dispose();
});
