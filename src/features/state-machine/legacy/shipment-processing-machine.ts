import { StateMachine, type StateGraph } from '@/features/state-machine/state-machine';

export type ProcessingState =
    | 'returningProduct'
    | 'idle'
    | 'resolvingBarcode'
    | 'loadingOrder'
    | 'creatingTransportPlace'
    | 'transferringContainer'
    | 'transferringProduct';

const processingGraph: StateGraph<ProcessingState> = {
    creatingTransportPlace: ['idle', 'transferringContainer', 'transferringProduct'],
    idle: [
        'returningProduct',
        'resolvingBarcode',
        'loadingOrder',
        'creatingTransportPlace',
        'transferringContainer',
        'transferringProduct',
    ],
    loadingOrder: ['idle'],
    resolvingBarcode: ['idle', 'loadingOrder', 'transferringContainer', 'transferringProduct'],
    returningProduct: ['idle'],
    transferringContainer: ['idle', 'creatingTransportPlace'],
    transferringProduct: ['idle', 'creatingTransportPlace'],
};

/** Request phases are independent of the shipment's business step. */
export class ShipmentProcessingMachine {
    private readonly machine = new StateMachine<ProcessingState>('idle', processingGraph);

    get state(): ProcessingState {
        return this.machine.state;
    }

    get isIdle(): boolean {
        return this.state === 'idle';
    }

    get isProcessing(): boolean {
        return !this.isIdle;
    }

    get isResolvingBarcode(): boolean {
        return this.state === 'resolvingBarcode';
    }

    get isLoadingOrder(): boolean {
        return this.state === 'loadingOrder';
    }

    get isCreatingTransportPlace(): boolean {
        return this.state === 'creatingTransportPlace';
    }

    get isTransferringContainer(): boolean {
        return this.state === 'transferringContainer';
    }

    get isTransferringProduct(): boolean {
        return this.state === 'transferringProduct';
    }

    startResolvingBarcode(): void {
        this.machine.transition('resolvingBarcode');
    }

    startLoadingOrder(): void {
        this.machine.transition('loadingOrder');
    }

    startCreatingTransportPlace(): void {
        this.machine.transition('creatingTransportPlace');
    }

    startTransferringContainer(): void {
        this.machine.transition('transferringContainer');
    }

    startTransferringProduct(): void {
        this.machine.transition('transferringProduct');
    }

    startReturningProduct(): void {
        this.machine.transition('returningProduct');
    }

    finish(): void {
        this.machine.transition('idle');
    }
}
