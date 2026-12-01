import { describe, expect, it } from 'vitest';

import { createDemoData } from '@/domain/shipment/demo-data';
import { ShipmentDataStore } from '@/domain/shipment/shipment-data-store';
import { ShipmentStateMachine } from '@/features/state-machine/legacy';

import { ScannerWorkflowOrchestrator } from './scanner-workflow-orchestrator';

async function setup() {
    const data = new ShipmentDataStore();
    const machine = new ShipmentStateMachine();
    const workflow = new ScannerWorkflowOrchestrator(machine, data, () => Promise.resolve(createDemoData()));

    workflow.start();
    await Promise.resolve();

    return { data, machine, workflow };
}

describe('Destination navigation selection', () => {
    it('accepts repeated selection without changing allocations or the source filter', async () => {
        const { data, workflow } = await setup();
        const id = workflow.activeTransportPlaceId!;

        workflow.selectContainer('C1');
        const filter = workflow.sourceFilter;
        const allocations = structuredClone(data.data?.allocationLines.map((line) => ({ ...line })));

        expect(workflow.selectTransportPlace(id)).toBe(true);
        expect(workflow.selectTransportPlace(id)).toBe(true);
        expect(workflow.activeTransportPlaceId).toBe(id);
        expect(workflow.sourceFilter).toEqual(filter);
        expect(data.data?.allocationLines).toEqual(allocations);
        workflow.dispose();
    });

    it('rejects navigation even to the active place while awaiting quantity', async () => {
        const { workflow } = await setup();

        workflow.selectContainer('C1');
        workflow.selectSourceLine('L1');
        workflow.command('request-transfer-quantity');
        expect(workflow.state).toBe('QuantityInput');
        expect(workflow.selectTransportPlace(workflow.activeTransportPlaceId!)).toBe(false);
        expect(workflow.state).toBe('QuantityInput');
        workflow.dispose();
    });

    it('rejects missing places and selection before initialization', async () => {
        const { workflow } = await setup();
        const id = workflow.activeTransportPlaceId;

        expect(workflow.selectTransportPlace('missing')).toBe(false);
        expect(workflow.activeTransportPlaceId).toBe(id);
        workflow.dispose();
        expect(workflow.selectTransportPlace(id!)).toBe(false);
    });

    it('rejects selection while a transfer is in progress', async () => {
        const { workflow } = await setup();
        const id = workflow.activeTransportPlaceId!;

        workflow.selectContainer('C1');
        workflow.machine.setContainerFilterMoving();
        expect(workflow.isBusy).toBe(true);
        expect(workflow.selectTransportPlace(id)).toBe(false);
        expect(workflow.activeTransportPlaceId).toBe(id);
        workflow.dispose();
    });
});

describe('Scanned transport place navigation', () => {
    it('publishes a new navigation revision for every successful scan, including the active empty place', async () => {
        const { data, workflow } = await setup();
        const initial = workflow.activeTransportPlaceId!;
        workflow.selectContainer('C1');
        workflow.send({ transportPlaceId: initial, type: 'transport-place-scanned' });
        expect(workflow.transportPlaceScanRevision).toBe(1);
        workflow.send({ transportPlaceId: initial, type: 'transport-place-scanned' });
        expect(workflow.transportPlaceScanRevision).toBe(2);
        const created = workflow.createTransportPlace()!;
        expect(workflow.transportPlaceScanRevision).toBe(2);
        workflow.send({ transportPlaceId: created, type: 'transport-place-scanned' });
        expect(workflow.transportPlaceScanRevision).toBe(3);
        expect(workflow.sourceFilter).toEqual({ containerId: 'C1', type: 'container' });
        expect(data.distributedUnits).toBe(0);
        workflow.dispose();
    });

    it('does not publish navigation for rejected scans', async () => {
        const { workflow } = await setup();
        workflow.send({ transportPlaceId: 'missing', type: 'transport-place-scanned' });
        expect(workflow.transportPlaceScanRevision).toBe(0);
        workflow.selectProduct('P1');
        workflow.selectSourceLine('L1');
        workflow.command('request-transfer-quantity');
        workflow.send({
            transportPlaceId: workflow.activeTransportPlaceId!,
            type: 'transport-place-scanned',
        });
        expect(workflow.transportPlaceScanRevision).toBe(0);
        workflow.command('cancel');
        workflow.dispose();
        workflow.send({
            transportPlaceId: workflow.activeTransportPlaceId!,
            type: 'transport-place-scanned',
        });
        expect(workflow.transportPlaceScanRevision).toBe(0);
    });
});
