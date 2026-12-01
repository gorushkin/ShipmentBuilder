import { expect, it, vi } from 'vitest';

import { noopAlertService } from '@/features/application-alerts/alert-service';
import { createShipmentRuntime } from '@/features/shipment-orchestrator/runtime';

it('keeps completed letter UI actions distinct from legacy CMD scopes', async () => {
    const runtime = createShipmentRuntime(noopAlertService);
    const workflow = runtime.shipmentOrchestrator;
    await workflow.scan('O00001');
    const scan = vi.fn((value: string) => workflow.scan(value));
    let completion = Promise.resolve();
    runtime.keyboard.onSequence((value) => {
        completion = scan(value);
    });
    runtime.keyboard.register({
        handler: () => {
            completion = workflow.createTransportPlace();
            return completion;
        },
        shortcut: 'n',
    });
    runtime.keyboard.submit('N');
    expect(scan).not.toHaveBeenCalled();
    await completion;
    runtime.keyboard.submit('CMD:ALL');
    await completion;
    expect(scan).toHaveBeenCalledWith('CMD:ALL');
    runtime.dispose();
});
