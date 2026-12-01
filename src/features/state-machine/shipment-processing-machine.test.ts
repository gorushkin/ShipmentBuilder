import { reaction } from 'mobx';
import { expect, it } from 'vitest';

import { ShipmentProcessingMachine } from './legacy/shipment-processing-machine';

it('exposes request phases through reactive getters and keeps instances independent', () => {
    const processing = new ShipmentProcessingMachine();
    const other = new ShipmentProcessingMachine();
    const observed: boolean[] = [];
    const stop = reaction(
        () => processing.isProcessing,
        (value) => observed.push(value)
    );

    expect(processing.isIdle).toBe(true);
    processing.startResolvingBarcode();
    expect(processing.isResolvingBarcode).toBe(true);
    expect(processing.isIdle).toBe(false);
    processing.startLoadingOrder();
    expect(processing.isLoadingOrder).toBe(true);
    expect(processing.isResolvingBarcode).toBe(false);
    expect(observed).toEqual([true]);
    processing.finish();
    processing.finish();
    expect(observed).toEqual([true, false]);
    expect(other.isIdle).toBe(true);
    expect('transition' in processing).toBe(false);
    stop();
});

it.each(['container', 'product'] as const)(
    'keeps processing active through automatic creation and %s transfer',
    (kind) => {
        const processing = new ShipmentProcessingMachine();
        const transfer = () => {
            if (kind === 'container') {
                processing.startTransferringContainer();
            } else {
                processing.startTransferringProduct();
            }
        };

        processing.startResolvingBarcode();
        transfer();
        processing.startCreatingTransportPlace();
        expect(processing.isCreatingTransportPlace).toBe(true);
        expect(processing.isProcessing).toBe(true);
        transfer();
        expect(processing.isTransferringContainer).toBe(kind === 'container');
        expect(processing.isTransferringProduct).toBe(kind === 'product');
        processing.finish();
        expect(processing.isIdle).toBe(true);
    }
);

it('rejects unrelated requests during processing and preserves the current phase', () => {
    const processing = new ShipmentProcessingMachine();
    processing.startLoadingOrder();
    expect(() => processing.startResolvingBarcode()).toThrow('Forbidden');
    expect(() => processing.startCreatingTransportPlace()).toThrow('Forbidden');
    expect(processing.isLoadingOrder).toBe(true);
    processing.finish();
    processing.startCreatingTransportPlace();
    expect(() => processing.startLoadingOrder()).toThrow('Forbidden');
    expect(processing.isCreatingTransportPlace).toBe(true);
    processing.finish();
    processing.startTransferringContainer();
    expect(() => processing.startTransferringProduct()).toThrow('Forbidden');
    expect(processing.isTransferringContainer).toBe(true);
});

it('blocks other phases until the product return finishes', () => {
    const processing = new ShipmentProcessingMachine();
    processing.startReturningProduct();
    expect(processing.state).toBe('returningProduct');
    expect(processing.isProcessing).toBe(true);
    expect(() => processing.startCreatingTransportPlace()).toThrow('Forbidden');
    expect(() => processing.startResolvingBarcode()).toThrow('Forbidden');
    processing.finish();
    expect(processing.isIdle).toBe(true);
});
