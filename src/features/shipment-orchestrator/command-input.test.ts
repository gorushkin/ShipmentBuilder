import { expect, it, vi } from 'vitest';

import { createDemoData } from '@/domain/shipment/demo-data';
import { ShipmentDataStore } from '@/domain/shipment/shipment-data-store';
import { barcodeCommands } from '@/features/scan-machine/commands';
import { ScannerWorkflowOrchestrator } from '@/features/scanner-workflow/scanner-workflow-orchestrator';
import { ShipmentStateMachine } from '@/features/state-machine/legacy';

import { classifyScannerInput } from './classify-scanner-input';
import { resolveCommand, ShipmentCommand } from './command-input';
import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const commands = Object.entries(barcodeCommands).map(([barcode, legacyCommand]) => ({
    command: resolveCommand(barcode)!,
    legacyCommand,
}));
const modes = ['none', 'container', 'product', 'line', 'quantity', 'busy', 'empty-place', 'no-places'] as const;
type Mode = (typeof modes)[number];

const setup = async (mode: Mode) => {
    const snapshot = createDemoData();
    if (mode === 'no-places') {
        snapshot.transportPlaces = [];
    } else if (mode !== 'empty-place') {
        snapshot.allocationLines = [
            { id: 'seed', quantity: 4, sourceLineId: 'L1', transportPlaceId: snapshot.transportPlaces[0].id },
        ];
    }
    const store = new ShipmentDataStore();
    const legacy = new ScannerWorkflowOrchestrator(new ShipmentStateMachine(), store, () =>
        Promise.resolve(structuredClone(snapshot))
    );
    legacy.start();
    await Promise.resolve();
    const api = new PseudoBackendAdapter();
    if (snapshot.transportPlaces.length) {
        await api.createTransportPlace('ORD-001');
    }
    vi.spyOn(api, 'getOrder').mockResolvedValue({ data: structuredClone(snapshot), ok: true });
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.loadOrder(snapshot.order.id);
    if (snapshot.transportPlaces[0]) {
        workflow.selectTransportPlace(snapshot.transportPlaces[0].id);
        legacy.selectTransportPlace(snapshot.transportPlaces[0].id);
        if (mode !== 'empty-place') {
            workflow.selectDestinationProduct('P1');
            legacy.selectDestinationProduct('P1');
        }
    }
    if (mode === 'container' || mode === 'line' || mode === 'quantity' || mode === 'busy') {
        legacy.selectContainer('C2');
        workflow.selectContainer('C2');
    }
    if (mode === 'product' || mode === 'empty-place' || mode === 'no-places') {
        legacy.selectProduct('P1');
        workflow.selectProduct('P1');
    }
    if (mode === 'line' || mode === 'quantity') {
        legacy.selectSourceLine('L3');
        workflow.selectSourceRow('L3');
    }
    if (mode === 'quantity') {
        legacy.command('request-transfer-quantity');
        workflow.requestTransferQuantity();
    }
    if (mode === 'busy') {
        legacy.machine.setContainerMoving();
        workflow.process.startPreparingTransfer();
    }
    return { alerts, api, legacy, store, workflow };
};

const allocations = (store: ShipmentDataStore) =>
    store.data!.allocationLines.map((line) => [line.sourceLineId, line.transportPlaceId, line.quantity]).sort();

it('keeps the canonical legacy table and classifies only complete known codes', () => {
    for (const [barcode, legacyCommand] of Object.entries(barcodeCommands)) {
        expect(resolveCommand(`  ${barcode.toLowerCase()}\r\n`)?.id).toBe(legacyCommand);
        expect(classifyScannerInput(barcode)).toEqual({ command: resolveCommand(barcode), type: 'command' });
    }
    for (const barcode of ['CMD:', 'CMD:UNKNOWN', 'CMD:LIN', 'C00001', '123', '']) {
        expect(classifyScannerInput(barcode)).toEqual({ barcode, type: 'entity-barcode' });
    }
});

it.each(modes)('matches every legacy command availability in %s', async (mode) => {
    const { legacy, workflow } = await setup(mode);
    for (const { command, legacyCommand } of commands) {
        expect(workflow.canCommand(command), command.id).toBe(legacy.canCommand(legacyCommand));
    }
    legacy.dispose();
});

for (const mode of ['container', 'product', 'line'] as const) {
    it.each(commands)('matches legacy execution of %s in ' + mode, async ({ command, legacyCommand }) => {
        const { api, legacy, store, workflow } = await setup(mode);
        const recognition = vi.spyOn(api, 'resolveBarcode');
        const accepted = legacy.canCommand(legacyCommand);
        legacy.command(legacyCommand);
        await workflow.command(command);
        if (accepted && (command.isQuantityTransfer || command.isQuantityReturn)) {
            legacy.submitQuantity(3);
            await workflow.confirmQuantity(3);
        }
        expect(recognition).not.toHaveBeenCalled();
        expect(allocations(workflow.dataStore)).toEqual(allocations(store));
        expect(workflow.sourceFilter).toEqual(legacy.sourceFilter);
        expect(workflow.selectedSourceLineId).toBe(legacy.selectedSourceLineId);
        expect(workflow.selectedDestinationProductId).toBe(legacy.selectedDestinationProductId);
        expect(workflow.activeTransportPlaceId).toBe(legacy.activeTransportPlaceId);
        if (!accepted && !command.isCancel) {
            expect(workflow.actionHistory.latestEvent?.title).toBe('Нет подходящего выбора для команды');
        }
        legacy.dispose();
    });
}

it('keeps unknown commands on the entity path, while known unavailable commands do not call recognition', async () => {
    const { api, legacy, workflow } = await setup('none');
    const recognition = vi.spyOn(api, 'resolveBarcode');
    await workflow.scan('cmd:product');
    expect(recognition).not.toHaveBeenCalled();
    await workflow.scan('CMD:UNKNOWN');
    expect(recognition).toHaveBeenCalledExactlyOnceWith('CMD:UNKNOWN');
    legacy.dispose();
});

it('returns only the active place from Products and preserves other place allocations', async () => {
    const { legacy, workflow } = await setup('none');
    const first = workflow.activeTransportPlaceId!;
    await workflow.createTransportPlace();
    const second = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L3' }, second, 6);
    workflow.clearDestinationFilter();
    workflow.setDestinationMode('Products');
    workflow.selectDestinationProduct('P1');
    await workflow.scan('CMD:RETURN-QTY');
    expect(workflow.quantityContext?.maximum).toBe(6);
    expect(workflow.quantityContext?.scopeLabel).toContain('ТМ');
    await workflow.confirmQuantity(2);
    expect(workflow.dataStore.returnAvailable(first)).toBe(4);
    expect(workflow.dataStore.returnAvailable(second)).toBe(4);
    workflow.selectDestinationProduct('P1');
    await workflow.scan('CMD:RETURN');
    expect(workflow.dataStore.returnAvailable(first)).toBe(4);
    expect(workflow.dataStore.returnAvailable(second)).toBe(0);
    workflow.dataStore.transferSourceLines(['L2'], second);
    await workflow.scan('CMD:RETURN-ALL');
    expect(workflow.dataStore.returnAvailable(second)).toBe(0);
    expect(workflow.dataStore.returnAvailable(first)).toBe(4);
    legacy.dispose();
});

it.each([true, false])(
    'finishes command quantity failure/success ok=%s without changing UI continuations',
    async (ok) => {
        const { api, legacy, workflow } = await setup('line');
        await workflow.scan('CMD:QTY');
        let finish!: (value: { ok: true } | { code: string; message: string; ok: false }) => void;
        vi.spyOn(api, 'transferProduct').mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            })
        );
        const pending = workflow.confirmQuantity(3);
        const history = workflow.actionHistory.entries.length;
        await workflow.scan('CMD:CANCEL');
        await workflow.scan('CMD:ALL');
        expect(workflow.actionHistory.entries).toHaveLength(history);
        finish(ok ? { ok: true } : { code: 'denied', message: 'Denied', ok: false });
        await pending;
        expect(workflow.state).toBe('Ready');
        expect(workflow.isQuantityDialogOpen).toBe(false);
        expect(workflow.sourceFilter).toBeNull();
        legacy.dispose();
    }
);

it('cancels either quantity origin with previous context intact and ignores commands before loading', async () => {
    const { api, legacy, workflow } = await setup('line');
    const source = workflow.selectedSourceLineId;
    await workflow.scan('CMD:QTY');
    await workflow.scan('CMD:RETURN');
    expect(workflow.state).toBe('QuantityInput');
    await workflow.scan('CMD:CANCEL');
    expect(workflow.selectedSourceLineId).toBe(source);
    workflow.requestReturnQuantity();
    await workflow.scan('cmd:cancel');
    expect(workflow.selectedSourceLineId).toBe(source);
    const blank = new ShipmentOrchestrator(api, { publish: vi.fn() });
    await blank.scan('CMD:ALL');
    expect(blank.actionHistory.entries).toHaveLength(0);
    legacy.dispose();
});

it.each([ShipmentCommand.cancel(), ShipmentCommand.transferFiltered()])('ignores %s after dispose', async (command) => {
    const { legacy, workflow } = await setup('product');
    workflow.dispose();
    const before = JSON.stringify([workflow.data, workflow.actionHistory.entries]);
    await workflow.command(command);
    expect(JSON.stringify([workflow.data, workflow.actionHistory.entries])).toBe(before);
    legacy.dispose();
});

it.each(['transfer', 'return'] as const)('ignores late %s command approval after dispose', async (direction) => {
    const { api, legacy, workflow } = await setup(direction === 'return' ? 'none' : 'container');
    let finish!: (value: { ok: true }) => void;
    const approval = direction === 'return' ? 'returnTransportPlace' : 'transferContainer';
    vi.spyOn(api, approval).mockReturnValueOnce(
        new Promise((resolve) => {
            finish = resolve;
        })
    );
    const pending = workflow.scan(direction === 'return' ? 'CMD:RETURN-ALL' : 'CMD:CONTAINER');
    const before = JSON.stringify([workflow.data, workflow.actionHistory.entries, workflow.sourceFilter]);
    workflow.dispose();
    finish({ ok: true });
    await pending;
    expect(JSON.stringify([workflow.data, workflow.actionHistory.entries, workflow.sourceFilter])).toBe(before);
    legacy.dispose();
});

it('ends a failed command return quantity while preserving UI-origin retries', async () => {
    const { api, legacy, workflow } = await setup('container');
    await workflow.scan('CMD:RETURN-QTY');
    vi.spyOn(api, 'returnProduct').mockResolvedValueOnce({ code: 'denied', message: 'Denied', ok: false });
    await workflow.confirmQuantity(2);
    expect(workflow.state).toBe('Ready');
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.isQuantityDialogOpen).toBe(false);
    expect(workflow.dataStore.distributedUnits).toBe(4);
    legacy.dispose();
});

it('keeps a place created before rejected command transfer and completes legacy cleanup', async () => {
    const { api, legacy, workflow } = await setup('no-places');
    workflow.selectSourceRow('L3');
    await workflow.scan('CMD:QTY');
    vi.spyOn(api, 'transferProduct').mockResolvedValueOnce({ code: 'denied', message: 'Denied', ok: false });
    await workflow.confirmQuantity(3);
    expect(workflow.data!.transportPlaces).toHaveLength(1);
    expect(workflow.activeTransportPlaceId).not.toBeNull();
    expect(workflow.state).toBe('Ready');
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.selectedSourceLineId).toBeNull();
    expect(workflow.dataStore.distributedUnits).toBe(0);
    legacy.dispose();
});

it('finishes a rejected command preparation without leaking compatibility origin into UI returns', async () => {
    const { legacy, workflow } = await setup('container');
    const place = workflow.activeTransportPlaceId!;
    workflow.data!.allocationLines.push({
        id: 'invalid',
        quantity: 1,
        sourceLineId: 'missing',
        transportPlaceId: place,
    });
    await workflow.scan('CMD:RETURN-ALL');
    expect(workflow.state).toBe('Ready');
    expect(workflow.sourceFilter).toBeNull();
    workflow.clearDestinationFilter();
    workflow.setDestinationMode('Products');
    workflow.selectDestinationProduct('P1');
    expect(workflow.canReturnDestinationProductRow).toBe(false);
    expect(workflow.canReturnTransportPlaceContents).toBe(false);
    legacy.dispose();
});

it.each([
    ['CMD:CANCEL', () => ShipmentCommand.cancel(), 'isCancel'],
    ['CMD:ALL', () => ShipmentCommand.transferFiltered(), 'isFilteredTransfer'],
    ['CMD:CONTAINER', () => ShipmentCommand.transferContainer(), 'isContainerTransfer'],
    ['CMD:LINE', () => ShipmentCommand.transferSourceLine(), 'isSourceLineTransfer'],
    ['CMD:NEXT', () => ShipmentCommand.transferNextProductLine(), 'isNextProductLineTransfer'],
    ['CMD:PRODUCT', () => ShipmentCommand.transferProduct(), 'isProductTransfer'],
    ['CMD:QTY', () => ShipmentCommand.requestTransferQuantity(), 'isQuantityTransfer'],
    ['CMD:RETURN', () => ShipmentCommand.returnProduct(), 'isReturnProduct'],
    ['CMD:RETURN-ALL', () => ShipmentCommand.returnTransportPlace(), 'isWholePlaceReturn'],
    ['CMD:RETURN-QTY', () => ShipmentCommand.requestReturnQuantity(), 'isQuantityReturn'],
] as const)('creates an immutable command equivalent to %s', (barcode, create, predicate) => {
    const command = create();
    expect(command).toEqual(resolveCommand(barcode));
    expect(command[predicate]).toBe(true);
    expect(Object.isFrozen(command)).toBe(true);
    expect(command.isReturn).toBe(barcode.startsWith('CMD:RETURN'));
});
