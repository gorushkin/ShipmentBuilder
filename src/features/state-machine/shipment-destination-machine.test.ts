import { reaction } from 'mobx';
import { expect, it } from 'vitest';

import {
    ShipmentDestinationMachine,
    destinationGraph,
    type ShipmentDestinationState,
} from './shipment-destination-machine';
import { ShipmentProcessMachine } from './shipment-process-machine';
import { ShipmentSourceMachine } from './shipment-source-machine';
import { StateMachine } from './state-machine';

it.each(Object.keys(destinationGraph) as ShipmentDestinationState[])(
    'supports every destination edge from %s',
    (from) => {
        for (const to of Object.keys(destinationGraph) as ShipmentDestinationState[]) {
            const machine = new StateMachine(from, destinationGraph);
            machine.transition(to);
            expect(machine.state).toBe(to);
        }
    }
);

it('keeps destination observable and independent without reacting to self transitions', () => {
    const destination = new ShipmentDestinationMachine();
    const source = new ShipmentSourceMachine();
    const process = new ShipmentProcessMachine();
    const states: ShipmentDestinationState[] = [];
    const stop = reaction(
        () => destination.state,
        (state) => states.push(state)
    );
    destination.setTransportPlaces();
    destination.setProducts();
    destination.setTransportPlaceFiltered();
    source.setContainerFiltered();
    process.startLoadingOrder();
    process.setReady();
    process.startPreparingTransfer();
    process.startTransfer();
    process.setReady();
    expect(destination.state).toBe('TransportPlaceFiltered');
    destination.setTransportPlaceFiltered();
    expect(states).toEqual(['Products', 'TransportPlaceFiltered']);
    expect(source.state).toBe('ContainerFiltered');
    stop();
});
