import { reaction, runInAction } from 'mobx';
import { expect, it, vi } from 'vitest';

import { ShipmentStateMachine } from './legacy/shipment-state-machine';

it('exposes named transitions while keeping the generic transition private', () => {
    const validate = vi.fn(() => {
        throw new Error('blocked');
    });
    const machine = new ShipmentStateMachine({ AwaitingScan: validate });
    expect(machine.state).toBe('WaitingForOrder');
    expect('transition' in machine).toBe(false);
    expect(() => machine.setContainerSelected()).toThrow('Forbidden');
    machine.setOrderLoading();
    expect(machine.canTransition('AwaitingScan')).toBe(true);
    expect(validate).not.toHaveBeenCalled();
    expect(() => machine.setAwaitingScan()).toThrow('blocked');
    expect(machine.state).toBe('OrderLoading');
});

it('preserves MobX batching and the saved-step contract through the S3 interface', () => {
    const machine = new ShipmentStateMachine();
    const changed = vi.fn();
    const dispose = reaction(() => machine.state, changed);
    runInAction(() => {
        machine.setOrderLoading();
        machine.setAwaitingScan();
        machine.setProductSelected();
        machine.setProductRowSelected();
    });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0][0]).toBe('ProductRowSelected');
    machine.saveWorkingStep();
    machine.setQuantityInput();
    machine.restore();
    expect(machine.state).toBe('ProductRowSelected');
    expect(() => machine.restore()).toThrow('No saved');
    machine.saveWorkingStep();
    machine.discardSaved();
    expect(() => machine.restore()).toThrow('No saved');
    dispose();
});

it('allows explicit container reset and order reload without enabling forbidden edges', () => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setContainerSelected();
    expect(machine.stepInfo?.title).toBe('Контейнер выбран');
    machine.setAwaitingScan();
    machine.setContainerSelected();
    machine.setOrderLoading();
    machine.setWaitingForOrder();
    expect(() => machine.setContainerSelected()).toThrow('Forbidden');
});

it('exposes scan availability for the active workflow without requiring callers to inspect steps', () => {
    const machine = new ShipmentStateMachine();
    expect(machine.canScan()).toBe(true);
    machine.setOrderLoading();
    expect(machine.canScan()).toBe(false);
    machine.setAwaitingScan();
    expect(machine.canScan()).toBe(true);
    machine.setContainerSelected();
    expect(machine.canScan()).toBe(true);
    machine.setContainerMoving();
    expect(machine.canScan()).toBe(false);
    machine.setAwaitingScan();
    machine.setProductSelected();
    expect(machine.canScan()).toBe(true);
    machine.setProductRowSelected();
    machine.setQuantityInput();
    expect(machine.canScan()).toBe(false);
});

it('clears the saved step atomically when entering order loading', () => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setContainerSelected();
    machine.saveWorkingStep();
    const stop = reaction(
        () => machine.state,
        () => {
            expect(() => machine.restore()).toThrow('No saved');
        }
    );
    machine.setOrderLoading();
    expect(machine.state).toBe('OrderLoading');
    expect(() => machine.restore()).toThrow('No saved');
    stop();
});

it('preserves the saved step when entering order loading fails validation', () => {
    let rejectLoading = false;
    const machine = new ShipmentStateMachine({
        OrderLoading: () => {
            if (rejectLoading) {
                throw new Error('blocked');
            }
        },
    });
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.saveWorkingStep();
    machine.setContainerSelected();
    rejectLoading = true;
    expect(() => machine.setOrderLoading()).toThrow('blocked');
    expect(machine.state).toBe('ContainerSelected');
    machine.restore();
    expect(machine.state).toBe('AwaitingScan');
});

it('returns a container-filter transfer to its selected container and blocks scanning while moving', () => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    expect(machine.canTransferContainer()).toBe(false);
    machine.setContainerSelected();
    expect(machine.canTransferContainer()).toBe(true);
    machine.setContainerFilterMoving();
    expect(machine.stepInfo?.title).toBe('Перенос контейнера');
    expect(machine.canScan()).toBe(false);
    expect(machine.canTransition('AwaitingScan')).toBe(false);
    machine.setContainerSelected();
    expect(machine.canTransferContainer()).toBe(true);
});

it('keeps container context for row selection, scans, transfer outcomes, reset and reload', () => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setContainerSelected();
    machine.setProductRowSelected();
    expect(machine.canScan()).toBe(true);
    expect(machine.canTransferContainer()).toBe(true);
    expect(machine.stepInfo?.title).toBe('Строка выбрана');
    machine.setContainerProductMoving();
    expect(machine.canScan()).toBe(false);
    expect(machine.stepInfo?.title).toBe('Перенос товара');
    expect(() => machine.setAwaitingScan()).toThrow('Forbidden');
    machine.setProductRowSelected();
    machine.setContainerFilterMoving();
    machine.setProductRowSelected();
    machine.setContainerProductMoving();
    machine.setContainerSelected();
    machine.setProductRowSelected();
    machine.setAwaitingScan();
    machine.setContainerSelected();
    machine.setProductRowSelected();
    machine.setOrderLoading();
    expect(machine.state).toBe('OrderLoading');
});

it('supports viewing and resetting a selected product with scan continuations', () => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setProductSelected();
    expect(machine.isProductSelected()).toBe(true);
    expect(machine.stepInfo?.title).toBe('Товар выбран');
    expect(machine.canScan()).toBe(true);
    expect(machine.canTransferContainer()).toBe(false);
    machine.setAwaitingScan();
    expect(machine.isProductSelected()).toBe(false);
    expect(machine.canScan()).toBe(true);
});

it.each(['row', 'all'] as const)('supports product %s execution and restores the exact working step', (scope) => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setProductSelected();
    machine.setProductRowSelected();
    machine.saveWorkingStep();
    if (scope === 'row') {
        machine.setSelectedProductMoving();
    } else {
        machine.setProductFilterMoving();
    }
    expect(machine.canScan()).toBe(false);
    expect(machine.stepInfo?.hint).toBe('Дождитесь завершения переноса');
    expect(() => machine.setContainerSelected()).toThrow('Forbidden');
    machine.restore();
    expect(machine.state).toBe('ProductRowSelected');
    machine.setProductSelected();
    machine.setSelectedProductMoving();
    machine.setProductSelected();
    machine.setProductFilterMoving();
    machine.setAwaitingScan();
});

it('keeps the working checkpoint across quantity failure and retry and clears it after restore', () => {
    const machine = new ShipmentStateMachine();
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setContainerSelected();
    machine.setProductRowSelected();
    machine.saveWorkingStep();
    machine.setQuantityInput();
    expect(machine.stepInfo?.title).toBe('Ввод количества');
    expect(machine.canScan()).toBe(false);
    expect(() => machine.setProductSelected()).toThrow('Forbidden');
    machine.setQuantityMoving();
    expect(machine.stepInfo?.title).toBe('Перенос количества');
    machine.setQuantityInput();
    expect(() => machine.saveWorkingStep()).toThrow();
    machine.setQuantityMoving();
    machine.restore();
    expect(machine.state).toBe('ProductRowSelected');
    expect(() => machine.restore()).toThrow();
});

it.each(['ContainerSelected', 'ProductSelected', 'AwaitingScan'] as const)(
    'finishes exhausted quantity transfer in %s',
    (target) => {
        const machine = new ShipmentStateMachine();
        machine.setOrderLoading();
        machine.setAwaitingScan();
        machine.setContainerSelected();
        machine.setProductRowSelected();
        machine.saveWorkingStep();
        machine.setQuantityInput();
        machine.setQuantityMoving();
        expect(machine.canTransition(target)).toBe(true);
        expect(machine.canTransition('OrderLoading')).toBe(false);
        if (target === 'ContainerSelected') {
            machine.setContainerSelected();
        } else if (target === 'ProductSelected') {
            machine.setProductSelected();
        } else {
            machine.setAwaitingScan();
        }
        machine.discardSaved();
        expect(() => machine.restore()).toThrow();
    }
);

it('saves ProductRowSelected only from that step and preserves an existing checkpoint on rejection', () => {
    const machine = new ShipmentStateMachine();
    expect(() => machine.saveProductRowSelected()).toThrow('expected ProductRowSelected, current WaitingForOrder');
    expect(() => machine.restore()).toThrow('No saved step');
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.setContainerSelected();
    machine.setProductRowSelected();
    machine.saveProductRowSelected();
    expect(() => machine.saveProductRowSelected()).toThrow('already');
    machine.setQuantityInput();
    expect(() => machine.saveProductRowSelected()).toThrow('current QuantityInput');
    machine.restore();
    expect(machine.state).toBe('ProductRowSelected');
    expect(() => machine.restore()).toThrow('No saved step');
});

it('rejects saving a working checkpoint outside working steps without modifying the saved point', () => {
    const machine = new ShipmentStateMachine();
    expect(() => machine.saveWorkingStep()).toThrow('Cannot save working step');
    machine.setOrderLoading();
    machine.setAwaitingScan();
    machine.saveAwaitingScan();
    machine.setContainerSelected();
    expect(() => machine.saveProductSelected()).toThrow('expected ProductSelected');
    machine.restore();
    expect(machine.state).toBe('AwaitingScan');
    machine.saveWorkingStep();
    machine.setProductSelected();
    machine.restore();
    machine.setProductSelected();
    machine.saveProductSelected();
    machine.setProductRowSelected();
    machine.restore();
    expect(machine.state).toBe('ProductSelected');
});
