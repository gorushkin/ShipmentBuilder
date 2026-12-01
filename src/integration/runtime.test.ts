import { describe, expect, it, vi } from 'vitest';

import { noopAlertService } from '@/features/application-alerts/alert-service';
import { createShipmentRuntime } from '@/features/shipment-orchestrator/runtime';

describe('application sessions', () => {
    it('starts empty and constructs independent workflow state and history on each mount', async () => {
        const first = createShipmentRuntime(noopAlertService);
        const second = createShipmentRuntime(noopAlertService);
        expect(first.shipmentOrchestrator.state).toBe('WaitingForOrder');
        expect(first.shipmentOrchestrator.data).toBeNull();
        expect('scannerWorkflowOrchestrator' in first).toBe(false);
        await first.shipmentOrchestrator.scan('O00001');
        expect(first.shipmentOrchestrator.state).toBe('Ready');
        expect(second.shipmentOrchestrator.state).toBe('WaitingForOrder');
        expect(second.shipmentOrchestrator.data).toBeNull();
        expect(second.shipmentOrchestrator.process).not.toBe(first.shipmentOrchestrator.process);
        expect(second.keyboard).not.toBe(first.keyboard);
        expect(second.shipmentOrchestrator.actionHistory.entries).toEqual([]);
        first.dispose();
        second.dispose();
    });

    it('connects keyboard sequences to the new API scenario and ignores them after disposal', async () => {
        const alerts = { publish: vi.fn() };
        const runtime = createShipmentRuntime(alerts);
        const workflow = runtime.shipmentOrchestrator;
        let completion = Promise.resolve();
        runtime.keyboard.onSequence((value) => {
            completion = workflow.scan(value);
        });
        const scan = async (value: string) => {
            runtime.keyboard.submit(value);
            await completion;
        };
        await scan('P00001');
        expect(workflow.state).toBe('WaitingForOrder');
        expect(alerts.publish).toHaveBeenCalledWith(expect.objectContaining({ code: 'order-barcode-required' }));
        await scan('O00001');
        expect(workflow.state).toBe('Ready');
        const data = workflow.data;
        const historyCount = workflow.actionHistory.entries.length;
        await scan('CMD:ALL');
        expect(workflow.data).toBe(data);
        expect(workflow.actionHistory.entries).toHaveLength(historyCount + 2);
        runtime.dispose();
        runtime.dispose();
        await workflow.scan('O00001');
        expect(workflow.actionHistory.entries).toHaveLength(historyCount + 2);
    });
});

it('explicitly loads once per application environment without barcode recognition', async () => {
    const { createApplicationEnvironment } = await import('./environment');
    const { MockShipmentApi } = await import('@/features/shipment-api');
    const getOrder = vi.spyOn(MockShipmentApi.prototype, 'getOrder');
    const resolveBarcode = vi.spyOn(MockShipmentApi.prototype, 'resolveBarcode');
    const surface = {} as HTMLElement;
    const first = createApplicationEnvironment(surface, surface);
    const second = createApplicationEnvironment(surface, surface);
    expect(getOrder.mock.calls).toEqual([['ORD-001'], ['ORD-001']]);
    expect(resolveBarcode).not.toHaveBeenCalled();
    await vi.waitFor(() => {
        expect(first.runtime.shipmentOrchestrator.state).toBe('Ready');
        expect(second.runtime.shipmentOrchestrator.state).toBe('Ready');
    });
    expect(first.runtime.shipmentOrchestrator.data).not.toBe(second.runtime.shipmentOrchestrator.data);
    first.runtime.dispose();
    second.runtime.dispose();
    vi.restoreAllMocks();
});
