import { runInAction } from 'mobx';

import { StateMachine, type StateValidators } from '@/features/state-machine/state-machine';

import { shipmentGraph, type ShipmentState } from './shipment-graph';

export type ShipmentStepInfo = Readonly<{ hint: string; title: string }>;

const stepInfo: Partial<Record<ShipmentState, ShipmentStepInfo>> = {
    AwaitingScan: { hint: 'Отсканируйте контейнер или товар', title: 'Ожидание сканирования' },
    ContainerFilterMoving: { hint: 'Дождитесь завершения переноса', title: 'Перенос контейнера' },
    ContainerProductMoving: { hint: 'Дождитесь завершения переноса', title: 'Перенос товара' },
    ContainerSelected: {
        hint: 'Отсканируйте товар, выберите строку или перенесите весь контейнер',
        title: 'Контейнер выбран',
    },
    OrderLoading: { hint: 'Дождитесь загрузки заказа', title: 'Загрузка заказа' },
    ProductFilterMoving: { hint: 'Дождитесь завершения переноса', title: 'Перенос всех строк товара' },
    ProductRowSelected: { hint: 'Перенесите выбранную строку или отсканируйте товар', title: 'Строка выбрана' },
    ProductSelected: {
        hint: 'Повторно отсканируйте товар для переноса следующей строки, используйте кнопки переноса или сбросьте фильтр',
        title: 'Товар выбран',
    },
    QuantityInput: { hint: 'Введите количество для переноса', title: 'Ввод количества' },
    QuantityMoving: { hint: 'Дождитесь завершения переноса', title: 'Перенос количества' },
    SelectedProductMoving: { hint: 'Дождитесь завершения переноса', title: 'Перенос строки товара' },
    TransportPlaceRowReturning: { hint: 'Дождитесь возврата товара в исходные контейнеры', title: 'Возврат товара' },
    WaitingForOrder: { hint: 'Отсканируйте заказ', title: 'Ожидание заказа' },
};

/** The application requests S3 steps through named methods for traceable call sites. */
export class ShipmentStateMachine {
    private readonly machine: StateMachine<ShipmentState>;

    constructor(validators: StateValidators<ShipmentState> = {}) {
        this.machine = new StateMachine('WaitingForOrder', shipmentGraph, validators);
    }

    get state(): ShipmentState {
        return this.machine.state;
    }

    get stepInfo(): ShipmentStepInfo | undefined {
        return stepInfo[this.state];
    }

    isWaitingForOrder(): boolean {
        return this.state === 'WaitingForOrder';
    }

    isOrderLoading(): boolean {
        return this.state === 'OrderLoading';
    }

    isAwaitingScan(): boolean {
        return this.state === 'AwaitingScan';
    }

    isContainerSelected(): boolean {
        return this.state === 'ContainerSelected';
    }

    isProductSelected(): boolean {
        return this.state === 'ProductSelected';
    }

    isProductRowSelected(): boolean {
        return this.state === 'ProductRowSelected';
    }

    isQuantityInput(): boolean {
        return this.state === 'QuantityInput';
    }

    isQuantityMoving(): boolean {
        return this.state === 'QuantityMoving';
    }

    canTransferContainer(): boolean {
        return this.isContainerSelected() || this.isProductRowSelected();
    }

    canScan(): boolean {
        return (
            this.isWaitingForOrder() || this.isAwaitingScan() || this.canTransferContainer() || this.isProductSelected()
        );
    }

    canTransition(target: ShipmentState): boolean {
        return this.machine.canTransition(target);
    }

    setWaitingForOrder(): void {
        this.machine.transition('WaitingForOrder');
    }

    setOrderLoading(): void {
        runInAction(() => {
            this.machine.transition('OrderLoading');
            this.machine.discardSaved();
        });
    }

    setAwaitingScan(): void {
        this.machine.transition('AwaitingScan');
    }

    setContainerSelected(): void {
        this.machine.transition('ContainerSelected');
    }

    setProductSelected(): void {
        this.machine.transition('ProductSelected');
    }

    setProductRowSelected(): void {
        this.machine.transition('ProductRowSelected');
    }

    setQuantityInput(): void {
        this.machine.transition('QuantityInput');
    }

    setReturnQuantityInput(): void {
        this.machine.transition('ReturnQuantityInput');
    }

    setContainerMoving(): void {
        this.machine.transition('ContainerMoving');
    }

    setContainerProductMoving(): void {
        this.machine.transition('ContainerProductMoving');
    }

    setSelectedProductMoving(): void {
        this.machine.transition('SelectedProductMoving');
    }

    setQuantityMoving(): void {
        this.machine.transition('QuantityMoving');
    }

    setContainerFilterMoving(): void {
        this.machine.transition('ContainerFilterMoving');
    }

    setProductFilterMoving(): void {
        this.machine.transition('ProductFilterMoving');
    }

    setTransportPlaceRowReturning(): void {
        this.machine.transition('TransportPlaceRowReturning');
    }

    setTransportPlaceQuantityReturning(): void {
        this.machine.transition('TransportPlaceQuantityReturning');
    }

    setTransportPlaceFilterReturning(): void {
        this.machine.transition('TransportPlaceFilterReturning');
    }

    saveProductRowSelected(): void {
        this.machine.save('ProductRowSelected');
    }

    saveAwaitingScan(): void {
        this.machine.save('AwaitingScan');
    }

    saveContainerSelected(): void {
        this.machine.save('ContainerSelected');
    }

    saveProductSelected(): void {
        this.machine.save('ProductSelected');
    }

    saveWorkingStep(): void {
        if (this.isAwaitingScan()) {
            this.saveAwaitingScan();
        } else if (this.isContainerSelected()) {
            this.saveContainerSelected();
        } else if (this.isProductSelected()) {
            this.saveProductSelected();
        } else if (this.isProductRowSelected()) {
            this.saveProductRowSelected();
        } else {
            throw new Error(`Cannot save working step: current ${this.state}`);
        }
    }

    restore(): void {
        this.machine.restore();
    }

    discardSaved(): void {
        this.machine.discardSaved();
    }
}
