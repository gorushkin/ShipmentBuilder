import { reaction } from 'mobx';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDemoData } from '@/domain/shipment/demo-data';
import { ShipmentDataStore } from '@/domain/shipment/shipment-data-store';
import { BarcodeInputAdapter, BarcodeResolver } from '@/features/scan-machine';
import { ShipmentStateMachine } from '@/features/state-machine/legacy';
import type { ShipmentState } from '@/features/state-machine/legacy';

import { ScannerWorkflowOrchestrator } from './scanner-workflow-orchestrator';

afterEach(() => vi.restoreAllMocks());

async function setup(emptyPlaces = false) {
    const data = new ShipmentDataStore();
    const machine = new ShipmentStateMachine();
    const snapshot = createDemoData();
    if (emptyPlaces) snapshot.transportPlaces = [];
    const workflow = new ScannerWorkflowOrchestrator(machine, data, () => Promise.resolve(snapshot));
    const adapter = new BarcodeInputAdapter(new BarcodeResolver(() => data.data), workflow);
    workflow.start();
    await Promise.resolve();
    return { data, machine, scan: (value: string) => adapter.submit(value), workflow };
}

function expectReset(workflow: ScannerWorkflowOrchestrator, _data: ShipmentDataStore) {
    expect(workflow.state).toBe('AwaitingScan');
    expect(workflow.source).toEqual({ kind: 'none' });
    expect(workflow.selectedSource).toBeNull();
    expect(workflow.selectedSourceLineId).toBeNull();
    expect(workflow.sourceFilter).toBeNull();
    expect(() => workflow.machine.restore()).toThrow('No saved');
}

describe('Explicit transfer orchestration', () => {
    it('uses one selected destination and resets after a repeated container scan', async () => {
        const { data, scan, workflow } = await setup();
        const id = workflow.createTransportPlace();
        scan('N00001');
        workflow.selectContainer('C1');
        expect(data.distributedUnits).toBe(0);
        scan('N00001');
        expect(data.distributedUnits).toBe(15);
        expect(data.data?.transportPlaces).toHaveLength(2);
        expect(data.data?.allocationLines.every((line) => line.transportPlaceId === id)).toBe(true);
        expectReset(workflow, data);
        scan('N00002');
        expect(data.distributedUnits).toBe(15);
        expect(workflow.state).toBe('ContainerSelected');
        workflow.dispose();
    });

    it('auto-creates exactly one destination when none is selected', async () => {
        const { data, scan, workflow } = await setup(true);
        scan('N00001');
        scan('N00001');
        expect(data.distributedUnits).toBe(15);
        expect(data.data?.transportPlaces).toHaveLength(1);
        expect(workflow.activeTransportPlaceId).toBe(data.data?.transportPlaces.at(-1)?.id);
        expectReset(workflow, data);
        expect(workflow.getSourceRows('products').length).toBeGreaterThan(0);
        workflow.dispose();
    });

    it.each([
        ['container scan', 'ContainerMoving', 15],
        // ContainerProductMoving now belongs to the active orchestrator; tested there.
        ['product scan', 'SelectedProductMoving', 10],
        ['container filter', 'ContainerFilterMoving', 15],
        ['product filter', 'ProductFilterMoving', 25],
    ] as const)('enters the distinct execution step for %s and executes once', async (scenario, state, units) => {
        // eslint-disable-next-line @typescript-eslint/unbound-method -- Preserve the implementation and explicitly apply it to the test store.
        const original = ShipmentDataStore.prototype.transferScoped;
        const transfer = vi.spyOn(ShipmentDataStore.prototype, 'transferScoped');
        const { data, scan, workflow } = await setup();
        transfer.mockImplementation((...args) => {
            expect(workflow.state).toBe(state);
            const before = workflow.activeTransportPlaceId;
            workflow.send({ containerId: 'C2', type: 'container-scanned' });
            workflow.barcodeUnknown();
            expect(workflow.selectTransportPlace(before!)).toBe(false);
            expect(workflow.state).toBe(state);
            return original.apply(data, args);
        });
        if (scenario.startsWith('container')) scan('N00001');
        else scan('10001');
        if (scenario === 'container scan') scan('N00001');
        else if (scenario.includes('filter')) workflow.command('transfer-filtered');
        else scan('10001');
        expect(transfer).toHaveBeenCalledTimes(1);
        expect(data.distributedUnits).toBe(units);
        expectReset(workflow, data);
        workflow.dispose();
    });

    it('makes move-row equivalent to the repeated product scan and ignores repeated clicks', async () => {
        const mouse = await setup();
        const scanner = await setup();
        mouse.workflow.selectProduct('P1');
        mouse.workflow.selectProduct('P1');
        expect(mouse.data.distributedUnits).toBe(0);
        expect(mouse.workflow.canCommand(mouse.workflow.selectedTransferCommand)).toBe(true);
        mouse.workflow.command(mouse.workflow.selectedTransferCommand);
        scanner.scan('10001');
        scanner.scan('10001');
        expect(mouse.data.data?.allocationLines).toEqual(scanner.data.data?.allocationLines);
        expect(mouse.data.distributedUnits).toBe(10);
        mouse.workflow.dispose();
        scanner.workflow.dispose();
    });

    it('requires a fresh selection after each single-row product transfer', async () => {
        const { data, scan, workflow } = await setup();
        scan('10001');
        scan('10001');
        expect(data.distributedUnits).toBe(10);
        scan('10001');
        expect(data.distributedUnits).toBe(10);
        scan('10001');
        expect(data.distributedUnits).toBe(25);
        expectReset(workflow, data);
        workflow.dispose();
    });

    it('keeps list context through row selection and quantity cancellation', async () => {
        // eslint-disable-next-line @typescript-eslint/unbound-method -- Preserve the implementation and explicitly apply it to the test store.
        const original = ShipmentDataStore.prototype.transferScoped;
        const transfer = vi.spyOn(ShipmentDataStore.prototype, 'transferScoped');
        const { data, scan, workflow } = await setup(true);
        workflow.selectContainer('C1');
        workflow.selectSourceLine('L1');
        expect(workflow.state).toBe('ProductRowSelected');
        const filter = workflow.sourceFilter;
        workflow.setSourceMode('containers');
        expect(workflow.state).toBe('ProductRowSelected');
        scan('CMD:QTY');
        expect(workflow.quantityContext?.maximum).toBe(10);
        for (const quantity of [0, -1, 1.5, 11, NaN]) workflow.submitQuantity(quantity);
        scan('N00002');
        scan('10003');
        workflow.barcodeUnknown();
        expect(workflow.state).toBe('QuantityInput');
        expect(data.distributedUnits).toBe(0);
        expect(data.data?.transportPlaces).toHaveLength(0);
        scan('CMD:CANCEL');
        expect(workflow.state).toBe('ProductRowSelected');
        expect(workflow.selectedSourceLineId).toBe('L1');
        expect(workflow.sourceFilter).toEqual(filter);
        expect(workflow.source).toEqual({ containerId: 'C1', kind: 'container' });
        scan('CMD:QTY');
        transfer.mockImplementation((...args) => {
            expect(workflow.state).toBe('QuantityMoving');
            return original.apply(data, args);
        });
        workflow.submitQuantity(4);
        expect(data.distributedUnits).toBe(4);
        expect(data.remainingLines.find((line) => line.id === 'L3')?.remainingQuantity).toBe(15);
        expectReset(workflow, data);
        workflow.dispose();
    });

    it('revalidates quantity against current data and leaves invalid input open', async () => {
        const { data, scan, workflow } = await setup();
        scan('10001');
        workflow.selectSourceLine('L1');
        scan('CMD:QTY');
        data.transferProductQuantity({
            productId: 'P1',
            quantity: 8,
            transportPlaceId: workflow.activeTransportPlaceId!,
        });
        workflow.submitQuantity(3);
        expect(workflow.state).toBe('QuantityInput');
        expect(workflow.quantityContext?.maximum).toBe(2);
        expect(data.distributedUnits).toBe(8);
        workflow.dispose();
    });

    it('resets after handled execution errors and never replays on restart', async () => {
        const transfer = vi.spyOn(ShipmentDataStore.prototype, 'transferScoped').mockImplementationOnce(() => {
            throw new Error('Failure');
        });
        const { data, scan, workflow } = await setup();
        scan('N00001');
        scan('N00001');
        expect(workflow.feedback.message).toBe('Failure');
        expectReset(workflow, data);
        workflow.dispose();
        workflow.start();
        expect(transfer).toHaveBeenCalledTimes(1);
        scan('N00001');
        expect(data.distributedUnits).toBe(0);
        scan('N00001');
        expect(data.distributedUnits).toBe(15);
        workflow.dispose();
    });

    it('publishes consistent data and step together after quantity execution', async () => {
        const { data, scan, workflow } = await setup();
        scan('10001');
        workflow.selectSourceLine('L1');
        scan('CMD:QTY');
        const observations: unknown[] = [];
        const dispose = reaction(
            () => [workflow.state, workflow.selectedSourceLineId, data.distributedUnits, workflow.sourceFilter],
            (value) => observations.push(value)
        );
        workflow.submitQuantity(3);
        expect(observations).toEqual([['AwaitingScan', null, 3, null]]);
        expectReset(workflow, data);
        dispose();
        workflow.dispose();
    });

    it('does not run operations when only the machine state changes', async () => {
        const { data, machine, workflow } = await setup();
        workflow.selectContainer('C1');
        machine.setContainerMoving();
        expect(data.distributedUnits).toBe(0);
        workflow.dispose();
    });
});

describe('Returns from each working mode', () => {
    const working: ShipmentState[] = ['AwaitingScan', 'ContainerSelected', 'ProductSelected', 'ProductRowSelected'];
    for (const state of working) {
        for (const command of ['return-product', 'request-return-quantity', 'return-transport-place'] as const) {
            it(`${state}: ${command} explicitly returns and resets`, async () => {
                // eslint-disable-next-line @typescript-eslint/unbound-method -- Preserve the implementation and explicitly apply it to the test store.
                const original = ShipmentDataStore.prototype.returnAvailable;
                const available = vi.spyOn(ShipmentDataStore.prototype, 'returnAvailable');
                const { data, workflow } = await setup();
                const id = workflow.activeTransportPlaceId!;
                data.transferSourceLines(['L1'], id);
                if (state === 'ContainerSelected') workflow.selectContainer('C2');
                if (state === 'ProductSelected' || state === 'ProductRowSelected') workflow.selectProduct('P1');
                if (state === 'ProductRowSelected') workflow.selectSourceLine('L3');
                workflow.selectDestinationProduct('P1');
                expect(workflow.state).toBe(state);
                const expected =
                    command === 'return-product'
                        ? 'TransportPlaceRowReturning'
                        : command === 'return-transport-place'
                          ? 'TransportPlaceFilterReturning'
                          : 'TransportPlaceQuantityReturning';
                const seen: string[] = [];
                available.mockImplementation((...args) => {
                    seen.push(workflow.state);
                    return original.apply(data, args);
                });
                expect(workflow.canCommand(command)).toBe(true);
                workflow.command(command);
                if (command === 'request-return-quantity') {
                    expect(workflow.state).toBe('ReturnQuantityInput');
                    workflow.submitQuantity(11);
                    expect(workflow.state).toBe('ReturnQuantityInput');
                    workflow.command('cancel');
                    expect(workflow.state).toBe(state);
                    expect(workflow.selectedDestinationProductId).toBe('P1');
                    if (state === 'ProductRowSelected') expect(workflow.selectedSourceLineId).toBe('L3');
                    workflow.command(command);
                    workflow.submitQuantity(4);
                }
                expect(seen).toContain(expected);
                expect(data.distributedUnits).toBe(command === 'request-return-quantity' ? 6 : 0);
                expectReset(workflow, data);
                workflow.dispose();
            });
        }
    }

    it('preserves allocations in other destinations', async () => {
        const { data, workflow } = await setup();
        const first = workflow.activeTransportPlaceId!;
        data.transferSourceLines(['L1'], first);
        const second = workflow.createTransportPlace()!;
        data.transferSourceLines(['L3'], second);
        workflow.selectTransportPlace(first);
        workflow.selectDestinationProduct('P1');
        workflow.command('return-product');
        expect(data.returnAvailable(first, 'P1')).toBe(0);
        expect(data.returnAvailable(second, 'P1')).toBe(15);
        expectReset(workflow, data);
        workflow.dispose();
    });
});

it('reports ambiguous scans without changing source, destination or data', async () => {
    const { data, scan, workflow } = await setup();
    const snapshot = createDemoData();
    snapshot.products[0].scanBarcode = 'N00002';
    data.setSnapshot(snapshot);
    scan('N00001');
    const place = workflow.activeTransportPlaceId;
    scan('N00002');
    expect(workflow.feedback.message).toBe('ШК неоднозначен');
    expect(workflow.source).toEqual({ containerId: 'C1', kind: 'container' });
    expect(workflow.activeTransportPlaceId).toBe(place);
    expect(data.distributedUnits).toBe(0);
    workflow.dispose();
});

it('clears the checkpoint after a failed quantity operation and allows a new input cycle', async () => {
    const transfer = vi.spyOn(ShipmentDataStore.prototype, 'transferScoped').mockImplementationOnce(() => {
        throw new Error('Quantity failure');
    });
    const { data, scan, workflow } = await setup();
    scan('10001');
    workflow.selectSourceLine('L1');
    workflow.command('request-transfer-quantity');
    workflow.submitQuantity(3);
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(workflow.feedback).toEqual({ kind: 'error', message: 'Quantity failure' });
    expectReset(workflow, data);
    scan('10001');
    workflow.selectSourceLine('L1');
    workflow.command('request-transfer-quantity');
    expect(workflow.state).toBe('QuantityInput');
    workflow.command('cancel');
    workflow.dispose();
});

it('resets after a failed return quantity operation', async () => {
    vi.spyOn(ShipmentDataStore.prototype, 'returnProductQuantity').mockImplementationOnce(() => {
        throw new Error('Return failure');
    });
    const { data, workflow } = await setup();
    data.transferSourceLines(['L1'], workflow.activeTransportPlaceId!);
    workflow.selectDestinationProduct('P1');
    workflow.command('request-return-quantity');
    workflow.submitQuantity(3);
    expect(workflow.feedback.message).toBe('Return failure');
    expectReset(workflow, data);
    expect(data.distributedUnits).toBe(10);
    workflow.dispose();
});

it('does not reinterpret a product-only command as a whole-container transfer', async () => {
    const { data, scan, workflow } = await setup();
    scan('N00001');
    expect(workflow.canCommand('transfer-product')).toBe(false);
    scan('CMD:PRODUCT');
    expect(workflow.state).toBe('ContainerSelected');
    expect(data.distributedUnits).toBe(0);
    workflow.dispose();
});
