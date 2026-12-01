import { StateMachine, type StateGraph } from './state-machine';

export type ShipmentSourceState = 'Unfiltered' | 'ContainerFiltered' | 'ProductFiltered';

export const sourceGraph: StateGraph<ShipmentSourceState> = {
    ContainerFiltered: ['Unfiltered', 'ProductFiltered'],
    ProductFiltered: ['Unfiltered', 'ContainerFiltered'],
    Unfiltered: ['ContainerFiltered', 'ProductFiltered'],
};

export class ShipmentSourceMachine {
    private readonly machine = new StateMachine<ShipmentSourceState>('Unfiltered', sourceGraph);

    get state(): ShipmentSourceState {
        return this.machine.state;
    }
    get isUnfiltered(): boolean {
        return this.state === 'Unfiltered';
    }
    get canSelectRow(): boolean {
        return !this.isUnfiltered;
    }
    get canTransferByFilter(): boolean {
        return !this.isUnfiltered;
    }

    setUnfiltered(): void {
        this.machine.transition('Unfiltered');
    }
    setContainerFiltered(): void {
        this.machine.transition('ContainerFiltered');
    }
    setProductFiltered(): void {
        this.machine.transition('ProductFiltered');
    }
}
