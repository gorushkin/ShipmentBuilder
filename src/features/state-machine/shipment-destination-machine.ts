import { StateMachine, type StateGraph } from './state-machine';

export type DestinationDisplayMode = 'TransportPlaces' | 'Products';
export type ShipmentDestinationState = DestinationDisplayMode | 'TransportPlaceFiltered';

export const destinationGraph: StateGraph<ShipmentDestinationState> = {
    Products: ['TransportPlaces', 'TransportPlaceFiltered'],
    TransportPlaceFiltered: ['TransportPlaces', 'Products'],
    TransportPlaces: ['Products', 'TransportPlaceFiltered'],
};

export class ShipmentDestinationMachine {
    private readonly machine = new StateMachine<ShipmentDestinationState>('TransportPlaces', destinationGraph);

    get state(): ShipmentDestinationState {
        return this.machine.state;
    }

    get isFiltered(): boolean {
        return this.state === 'TransportPlaceFiltered';
    }

    get canSelectProduct(): boolean {
        return this.state !== 'TransportPlaces';
    }

    setTransportPlaces(): void {
        this.machine.transition('TransportPlaces');
    }

    setProducts(): void {
        this.machine.transition('Products');
    }

    setTransportPlaceFiltered(): void {
        this.machine.transition('TransportPlaceFiltered');
    }
}
