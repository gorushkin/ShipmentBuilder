import { reaction } from 'mobx';
import { expect, it } from 'vitest';

import { ShipmentProcessMachine, processGraph, type ShipmentProcessState } from './shipment-process-machine';
import { ShipmentSourceMachine } from './shipment-source-machine';
import { StateMachine } from './state-machine';

const states = Object.keys(processGraph) as ShipmentProcessState[];

it.each(states)('validates every transition from %s', (from) => {
    for (const to of states) {
        const machine = new StateMachine(from, processGraph);
        if (from === to || processGraph[from].includes(to)) {
            machine.transition(to);
            expect(machine.state).toBe(to);
        } else {
            expect(() => machine.transition(to)).toThrow('Forbidden');
            expect(machine.state).toBe(from);
        }
    }
});

it('keeps the source independent throughout creation, transfer, quantity input and return', () => {
    const source = new ShipmentSourceMachine();
    const process = new ShipmentProcessMachine();
    const busy: boolean[] = [];
    const stop = reaction(
        () => process.isProcessing,
        (value) => busy.push(value)
    );
    process.startLoadingOrder();
    process.setReady();
    source.setContainerFiltered();
    process.startPreparingTransfer();
    expect(process.canScan).toBe(false);
    process.startCreatingTransportPlace();
    process.startTransfer();
    expect(source.state).toBe('ContainerFiltered');
    process.setReady();
    source.setProductFiltered();
    process.setQuantityInput();
    expect(process.canScan).toBe(false);
    expect(process.isProcessing).toBe(false);
    expect(source.state).toBe('ProductFiltered');
    process.setReady();
    process.startReturn();
    process.setReady();
    expect(source.state).toBe('ProductFiltered');
    expect(busy).toEqual([true, false, true, false, true, false]);
    expect('restore' in process).toBe(false);
    stop();
});
