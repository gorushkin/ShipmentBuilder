import { StateMachine, type StateGraph } from './state-machine';

export type ScanResumeTarget = 'WaitingForOrder' | 'Ready';
export type ShipmentProcessState =
    | ScanResumeTarget
    | 'QuantityInput'
    | 'ResolvingBarcode'
    | 'LoadingOrder'
    | 'PreparingTransfer'
    | 'CreatingTransportPlace'
    | 'Transferring'
    | 'Returning'
    | 'DeleteConfirmation'
    | 'DeletingTransportPlace';

export const processGraph: StateGraph<ShipmentProcessState> = {
    CreatingTransportPlace: ['Transferring', 'Ready', 'QuantityInput'],
    DeleteConfirmation: ['DeletingTransportPlace', 'Ready'],
    DeletingTransportPlace: ['Ready'],
    LoadingOrder: ['Ready', 'WaitingForOrder'],
    PreparingTransfer: ['CreatingTransportPlace', 'Transferring', 'Ready', 'QuantityInput'],
    QuantityInput: ['PreparingTransfer', 'Returning', 'Ready'],
    Ready: [
        'DeleteConfirmation',
        'DeletingTransportPlace',
        'ResolvingBarcode',
        'LoadingOrder',
        'QuantityInput',
        'PreparingTransfer',
        'CreatingTransportPlace',
        'Returning',
    ],
    ResolvingBarcode: ['WaitingForOrder', 'Ready', 'LoadingOrder', 'PreparingTransfer'],
    Returning: ['Ready', 'QuantityInput'],
    Transferring: ['Ready', 'QuantityInput'],
    WaitingForOrder: ['ResolvingBarcode', 'LoadingOrder'],
};

export class ShipmentProcessMachine {
    private readonly machine = new StateMachine<ShipmentProcessState>('WaitingForOrder', processGraph);

    get state(): ShipmentProcessState {
        return this.machine.state;
    }
    get isReady(): boolean {
        return this.state === 'Ready';
    }
    get isQuantityInput(): boolean {
        return this.state === 'QuantityInput';
    }
    get canScan(): boolean {
        return this.isReady || this.state === 'WaitingForOrder';
    }
    get isProcessing(): boolean {
        return !this.canScan && !this.isQuantityInput && this.state !== 'DeleteConfirmation';
    }

    setReady(): void {
        this.machine.transition('Ready');
    }
    setWaitingForOrder(): void {
        this.machine.transition('WaitingForOrder');
    }
    setQuantityInput(): void {
        this.machine.transition('QuantityInput');
    }
    startRecognition(): void {
        this.machine.transition('ResolvingBarcode');
    }
    startLoadingOrder(): void {
        this.machine.transition('LoadingOrder');
    }
    startPreparingTransfer(): void {
        this.machine.transition('PreparingTransfer');
    }
    startCreatingTransportPlace(): void {
        this.machine.transition('CreatingTransportPlace');
    }
    startTransfer(): void {
        this.machine.transition('Transferring');
    }
    startDeleteConfirmation(): void {
        this.machine.transition('DeleteConfirmation');
    }
    startDeletingTransportPlace(): void {
        this.machine.transition('DeletingTransportPlace');
    }
    startReturn(): void {
        this.machine.transition('Returning');
    }

    finishRecognition(target: ScanResumeTarget): void {
        this.machine.transition(target);
    }
}
