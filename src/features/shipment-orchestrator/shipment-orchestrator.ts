import { makeAutoObservable, runInAction } from 'mobx';

import {
    ShipmentDataStore,
    type ProductReturnPlan,
    type TransportPlaceReturnPlan,
    type ProductReturnScope,
    type SourceFilter,
} from '@/domain/shipment/shipment-data-store';
import { ActionHistoryStore } from '@/features/action-history';
import { type AlertService } from '@/features/application-alerts';
import {
    ShipmentDestinationMachine,
    ShipmentProcessMachine,
    ShipmentSourceMachine,
    type DestinationDisplayMode,
    type ScanResumeTarget,
} from '@/features/state-machine';

import type { ApiFailure, ResolvedBarcode, ShipmentWorkflowApi } from './api';
import { classifyScannerInput } from './classify-scanner-input';
import type { ShipmentCommand } from './command-input';
import { deriveShipmentStepInfo } from './derive-shipment-step-info';

type TransferScope =
    | { productId: string; quantity: number; sourceLineId: string; type: 'quantity' }
    | { containerId: string; type: 'container' }
    | { containerId: string; productId: string; type: 'product' }
    | { sourceLineId: string; type: 'line' }
    | { productId: string; sourceLineIds: string[]; type: 'product-line' | 'product-filter' };

type ReturnContext =
    | { failureTarget: 'Ready'; kind: 'row'; productId: string; transportPlaceId: string }
    | { failureTarget: 'QuantityInput'; kind: 'quantity'; plan: ProductReturnPlan }
    | { failureTarget: 'Ready'; kind: 'transport-place'; plan: TransportPlaceReturnPlan };

const describeTransferScope = (scope: TransferScope): string => {
    if (scope.type === 'line' || scope.type === 'quantity') {
        return scope.sourceLineId;
    }

    if ('sourceLineIds' in scope) {
        return `${scope.type}: ${scope.productId} [${scope.sourceLineIds.join(', ')}]`;
    }

    return scope.containerId;
};

export class ShipmentOrchestrator {
    readonly destination = new ShipmentDestinationMachine();
    lastUnfilteredDestinationMode: DestinationDisplayMode = 'TransportPlaces';

    readonly source = new ShipmentSourceMachine();
    readonly process = new ShipmentProcessMachine();
    readonly dataStore = new ShipmentDataStore();
    readonly actionHistory = new ActionHistoryStore();

    sourceFilter: SourceFilter | null = null;
    activeTransportPlaceId: string | null = null;
    selectedSourceLineId: string | null = null;
    selectedDestinationProductId: string | null = null;

    quantityError: string | null = null;

    private quantitySession:
        { direction: 'transfer'; sourceLineId: string } | { direction: 'return'; scope: ProductReturnScope } | null =
        null;

    private deletionContext: { number: string; plan: TransportPlaceReturnPlan } | null = null;

    private returnContext: ReturnContext | null = null;

    private recognitionContext: { resumeTarget: ScanResumeTarget } | null = null;
    private transferContext: {
        destinationId: string | null;
        failureTarget: 'Ready' | 'QuantityInput';
        scope: TransferScope;
    } | null = null;
    private creationContext: 'manual' | 'for-transfer' | null = null;

    private commandOrigin = false;

    private disposed = false;
    private readonly api: ShipmentWorkflowApi;
    private readonly alerts: AlertService;

    constructor(api: ShipmentWorkflowApi, alerts: AlertService) {
        this.api = api;
        this.alerts = alerts;

        makeAutoObservable<this, 'api' | 'alerts'>(
            this,
            {
                actionHistory: false,
                alerts: false,
                api: false,
                dataStore: false,
                destination: false,
                process: false,
                source: false,
            },
            { autoBind: true }
        );
    }

    get state() {
        return this.process.state;
    }

    get data() {
        return this.dataStore.data;
    }

    get filteredRemainingLines() {
        return this.dataStore.remainingLinesForFilter(this.sourceFilter);
    }

    get processingState() {
        return this.process.state;
    }

    get isProcessing(): boolean {
        return this.process.isProcessing;
    }

    get canInteractWithDestination(): boolean {
        return !this.disposed && this.process.isReady && this.dataStore.hasSnapshot;
    }

    get canChangeDestinationMode(): boolean {
        return this.canInteractWithDestination && !this.destination.isFiltered;
    }

    get canSelectTransportPlace(): boolean {
        return this.canInteractWithDestination && this.destination.state === 'TransportPlaces';
    }

    get canClearDestinationFilter(): boolean {
        return this.canInteractWithDestination && this.destination.isFiltered;
    }

    setDestinationMode(mode: DestinationDisplayMode): void {
        if (!this.canChangeDestinationMode || (mode !== 'Products' && mode !== 'TransportPlaces')) {
            return;
        }
        if (this.destination.state === mode) {
            return;
        }

        this.selectedDestinationProductId = null;
        this.lastUnfilteredDestinationMode = mode;

        if (mode === 'Products') {
            this.destination.setProducts();
            return;
        }

        this.destination.setTransportPlaces();
    }

    selectTransportPlace(transportPlaceId: string): void {
        if (!this.canSelectTransportPlace || !this.dataStore.hasTransportPlace(transportPlaceId)) {
            return;
        }

        this.activateDestinationFilter(transportPlaceId);
    }

    clearDestinationFilter(): void {
        if (!this.canClearDestinationFilter) {
            return;
        }

        this.selectedDestinationProductId = null;

        if (this.lastUnfilteredDestinationMode === 'Products') {
            this.destination.setProducts();
            return;
        }

        this.destination.setTransportPlaces();
    }

    private activateDestinationFilter(transportPlaceId: string): void {
        if (!this.destination.isFiltered) {
            this.lastUnfilteredDestinationMode = this.destination.state === 'Products' ? 'Products' : 'TransportPlaces';
        }

        this.activeTransportPlaceId = transportPlaceId;
        this.selectedDestinationProductId = null;
        this.destination.setTransportPlaceFiltered();
    }

    get canSelectDestinationProduct(): boolean {
        return (
            this.canInteractWithDestination &&
            this.destination.canSelectProduct &&
            (!this.destination.isFiltered || this.dataStore.hasTransportPlace(this.activeTransportPlaceId))
        );
    }

    get canReturnDestinationProductRow(): boolean {
        return (
            (this.canSelectDestinationProduct || (this.commandOrigin && this.canInteractWithDestination)) &&
            (this.destination.isFiltered || this.commandOrigin) &&
            this.selectedDestinationProductId !== null &&
            this.dataStore.returnAvailable(this.activeTransportPlaceId, this.selectedDestinationProductId) > 0
        );
    }

    selectDestinationProduct(productId: string): void {
        if (
            !this.canSelectDestinationProduct ||
            !(this.destination.isFiltered
                ? this.dataStore.returnAvailable(this.activeTransportPlaceId, productId)
                : this.dataStore.distributedProductQuantity(productId))
        ) {
            return;
        }

        this.selectedDestinationProductId = productId;
        this.actionHistory.append({
            description: `${productId} · ${this.activeTransportPlaceId}`,
            level: 'info',
            title: 'Товар в ТМ выбран',
            type: 'destination-product-selected',
        });
    }

    async returnDestinationProductRow(): Promise<void> {
        if (
            !this.canReturnDestinationProductRow ||
            !this.selectedDestinationProductId ||
            !this.activeTransportPlaceId
        ) {
            return;
        }

        const productId = this.selectedDestinationProductId;
        const transportPlaceId = this.activeTransportPlaceId;
        const quantity = this.dataStore.returnAvailable(transportPlaceId, productId);
        const description = `${productId} · ${transportPlaceId}: ${quantity} шт.`;

        this.returnContext = { failureTarget: 'Ready', kind: 'row', productId, transportPlaceId };

        this.process.startReturn();
        this.actionHistory.append({
            description,
            level: 'info',
            title: 'Возврат товара',
            type: 'product-return-requested',
        });

        const result = await this.api.returnProduct();

        if (this.disposed) {
            return;
        }

        runInAction(() => {
            const applied = result.ok ? this.dataStore.returnProduct({ productId, transportPlaceId }) : null;

            if (result.ok && applied?.ok) {
                this.selectedDestinationProductId = null;
                this.actionHistory.append({
                    description,
                    level: 'success',
                    title: `Возвращено ${quantity} шт.`,
                    type: 'product-returned',
                });
            } else {
                const failure = result.ok
                    ? {
                          code: applied && !applied.ok ? applied.code : 'product-return-failed',
                          message: 'Не удалось применить возврат',
                          ok: false as const,
                      }
                    : result;
                this.actionHistory.append({
                    description: `${description} · ${failure.code}`,
                    level: 'error',
                    title: failure.message,
                    type: 'product-return-failed',
                });
                this.alerts.publish({ code: failure.code, message: failure.message, type: 'error' });
            }

            this.returnContext = null;
            this.finishCommand();
            this.process.setReady();
        });
    }

    get canReturnTransportPlaceContents(): boolean {
        return (
            this.canInteractWithDestination &&
            (this.destination.isFiltered || this.commandOrigin) &&
            this.dataStore.hasTransportPlace(this.activeTransportPlaceId) &&
            this.dataStore.transportPlaceContentsQuantity(this.activeTransportPlaceId!) > 0
        );
    }

    async returnTransportPlaceContents(): Promise<void> {
        if (!this.canReturnTransportPlaceContents || !this.activeTransportPlaceId) {
            return;
        }

        const plan = this.dataStore.planTransportPlaceReturn(this.activeTransportPlaceId);

        if (!plan.ok) {
            this.reject(
                { code: plan.code, message: 'Не удалось подготовить возврат содержимого ТМ', ok: false },
                'transport-place-return-failed'
            );
            this.finishCommand();
            return;
        }

        const { quantity, transportPlaceId } = plan.value;
        const description = `${transportPlaceId}: ${quantity} шт.`;

        this.returnContext = { failureTarget: 'Ready', kind: 'transport-place', plan: plan.value };
        this.process.startReturn();
        this.actionHistory.append({
            description,
            level: 'info',
            title: 'Возврат всего содержимого ТМ',
            type: 'transport-place-return-requested',
        });

        const result = await this.api.returnTransportPlace();
        if (this.disposed) {
            return;
        }

        runInAction(() => {
            if (!result.ok) {
                this.finishWholePlaceReturnFailure(result, description);
                return;
            }

            const applied = this.dataStore.applyTransportPlaceReturn(plan.value);
            if (!applied.ok) {
                this.finishWholePlaceReturnFailure(
                    { code: applied.code, message: 'Не удалось применить возврат содержимого ТМ', ok: false },
                    description
                );
                return;
            }

            const parts = applied.value.parts
                .map((part) => `${part.productId}/${part.sourceLineId}: ${part.quantity}`)
                .join(', ');
            this.selectedDestinationProductId = null;
            this.actionHistory.append({
                description: `${description} · ${parts}`,
                level: 'success',
                title: `Возвращено из ТМ ${applied.value.quantity} шт.`,
                type: 'transport-place-returned',
            });
            this.returnContext = null;
            this.finishCommand();
            this.process.setReady();
        });
    }

    private finishWholePlaceReturnFailure(failure: ApiFailure, description: string): void {
        this.actionHistory.append({
            description: `${description} · ${failure.code}`,
            level: 'error',
            title: failure.message,
            type: 'transport-place-return-failed',
        });
        this.alerts.publish({ code: failure.code, message: failure.message, type: 'error' });
        this.returnContext = null;
        this.finishCommand();
        this.process.setReady();
    }

    get quantityContext() {
        if (!this.isQuantityDialogOpen) {
            return null;
        }

        if (this.quantitySession?.direction === 'return') {
            const { scope } = this.quantitySession;
            const product = this.dataStore.getProduct(scope.productId);
            const place = scope.kind === 'place' ? this.dataStore.getTransportPlace(scope.transportPlaceId) : undefined;
            const scopeLabel = scope.kind === 'place' ? `ТМ: ${place?.number ?? scope.transportPlaceId}` : 'Все ТМ';

            return product
                ? {
                      container: undefined,
                      direction: 'return' as const,
                      maximum: this.dataStore.returnQuantityAvailable(scope),
                      product,
                      scopeLabel,
                  }
                : null;
        }

        const line = this.filteredRemainingLines.find((item) => item.id === this.selectedSourceLineId);
        const product = this.dataStore.getProduct(line?.productId);
        const container = this.dataStore.getContainer(line?.containerId);

        return line && product && container
            ? {
                  container,
                  direction: 'transfer' as const,
                  maximum: line.remainingQuantity,
                  product,
                  scopeLabel: `Контейнер: ${container.barcode}`,
              }
            : null;
    }

    get isQuantityDialogOpen(): boolean {
        return this.quantitySession !== null;
    }

    get canTransferQuantity(): boolean {
        return (
            !this.disposed &&
            this.process.isReady &&
            this.selectedSourceLineId !== null &&
            this.filteredRemainingLines.some(
                (line) => line.id === this.selectedSourceLineId && line.remainingQuantity > 0
            )
        );
    }

    requestTransferQuantity(): void {
        if (!this.canTransferQuantity) {
            return;
        }

        this.quantityError = null;
        this.quantitySession = { direction: 'transfer', sourceLineId: this.selectedSourceLineId! };
        this.process.setQuantityInput();
        this.actionHistory.append({ level: 'info', title: 'Ввод количества', type: 'quantity-input-opened' });
    }

    cancelTransferQuantity(): void {
        if (
            this.disposed ||
            this.isProcessing ||
            !this.process.isQuantityInput ||
            this.quantitySession?.direction !== 'transfer'
        ) {
            return;
        }

        this.quantitySession = null;
        this.commandOrigin = false;
        this.process.setReady();
        this.quantityError = null;
        this.actionHistory.append({
            level: 'info',
            title: 'Ввод количества отменён',
            type: 'quantity-input-cancelled',
        });
    }

    async confirmTransferQuantity(quantity: number): Promise<void> {
        if (this.disposed || !this.process.isQuantityInput || this.quantitySession?.direction !== 'transfer') {
            return;
        }

        const sourceLineId = this.quantitySession.sourceLineId;
        const line = this.filteredRemainingLines.find((item) => item.id === sourceLineId);
        if (!line || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > line.remainingQuantity) {
            this.quantityError = 'Введите целое количество от 1 до остатка строки';
            return;
        }

        this.quantityError = null;
        await this.transferGoodsToTransportPlace({
            productId: line.productId,
            quantity,
            sourceLineId: line.id,
            type: 'quantity',
        });
    }

    private get selectedReturnScope(): ProductReturnScope | null {
        if (this.commandOrigin && this.selectedDestinationProductId && this.activeTransportPlaceId) {
            return {
                kind: 'place',
                productId: this.selectedDestinationProductId,
                transportPlaceId: this.activeTransportPlaceId,
            };
        }
        if (!this.selectedDestinationProductId) {
            return null;
        }
        if (this.destination.state === 'Products') {
            return { kind: 'all-places', productId: this.selectedDestinationProductId };
        }
        if (this.destination.isFiltered && this.dataStore.hasTransportPlace(this.activeTransportPlaceId)) {
            return {
                kind: 'place',
                productId: this.selectedDestinationProductId,
                transportPlaceId: this.activeTransportPlaceId!,
            };
        }

        return null;
    }

    get canReturnQuantity(): boolean {
        const scope = this.selectedReturnScope;
        return this.canInteractWithDestination && scope !== null && this.dataStore.returnQuantityAvailable(scope) > 0;
    }

    requestReturnQuantity(): void {
        const scope = this.selectedReturnScope;
        if (!this.canReturnQuantity || !scope) {
            return;
        }

        this.quantityError = null;
        this.quantitySession = { direction: 'return', scope };
        this.process.setQuantityInput();
        this.actionHistory.append({
            description: `${scope.productId} · ${scope.kind === 'place' ? scope.transportPlaceId : 'Все ТМ'}`,
            level: 'info',
            title: 'Ввод количества для возврата',
            type: 'return-quantity-input-opened',
        });
    }

    cancelQuantity(): void {
        const isReturn = this.quantitySession?.direction === 'return';
        if (!isReturn) {
            this.cancelTransferQuantity();
            return;
        }
        if (this.disposed || !this.process.isQuantityInput) {
            return;
        }

        this.quantitySession = null;
        this.commandOrigin = false;
        this.quantityError = null;
        this.process.setReady();
        this.actionHistory.append({
            level: 'info',
            title: 'Ввод количества для возврата отменён',
            type: 'return-quantity-input-cancelled',
        });
    }

    async confirmQuantity(quantity: number): Promise<void> {
        if (this.quantitySession?.direction === 'return') {
            await this.confirmReturnQuantity(quantity);
            return;
        }

        await this.confirmTransferQuantity(quantity);
    }

    async confirmReturnQuantity(quantity: number): Promise<void> {
        if (this.disposed || !this.process.isQuantityInput || this.quantitySession?.direction !== 'return') {
            return;
        }

        const { scope } = this.quantitySession;
        const plan = this.dataStore.planProductQuantityReturn(scope, quantity);
        if (!plan.ok) {
            this.quantityError = 'Введите целое количество от 1 до остатка строки';
            return;
        }

        const scopeLabel = scope.kind === 'place' ? scope.transportPlaceId : 'Все ТМ';
        const description = `${scope.productId} · ${scopeLabel}: ${quantity} шт.`;
        this.quantityError = null;
        this.returnContext = { failureTarget: 'QuantityInput', kind: 'quantity', plan: plan.value };
        this.process.startReturn();
        this.actionHistory.append({
            description,
            level: 'info',
            title: 'Возврат количества',
            type: 'quantity-return-requested',
        });

        const result = await this.api.returnProduct();
        if (this.disposed) {
            return;
        }

        runInAction(() => {
            if (!result.ok) {
                this.failQuantityReturn(result, description);
                return;
            }

            const applied = this.dataStore.applyProductQuantityReturn(plan.value);
            if (!applied.ok) {
                this.failQuantityReturn(
                    { code: applied.code, message: 'Не удалось применить возврат', ok: false },
                    description
                );
                return;
            }

            if (this.dataStore.returnQuantityAvailable(scope) === 0) {
                this.selectedDestinationProductId = null;
            }
            const parts = applied.value.parts
                .map((part) => `${part.transportPlaceId}/${part.sourceLineId}: ${part.quantity}`)
                .join(', ');
            this.actionHistory.append({
                description: `${description} · ${parts}`,
                level: 'success',
                title: `Возвращено ${quantity} шт.`,
                type: 'quantity-returned',
            });
            this.quantitySession = null;
            this.returnContext = null;
            this.finishCommand();
            this.process.setReady();
        });
    }

    private failQuantityReturn(failure: ApiFailure, description: string): void {
        this.quantityError = failure.message;
        this.actionHistory.append({
            description: `${description} · ${failure.code}`,
            level: 'error',
            title: failure.message,
            type: 'quantity-return-failed',
        });
        this.alerts.publish({ code: failure.code, message: failure.message, type: 'error' });
        if (this.finishCommand()) {
            this.returnContext = null;
            return;
        }
        if (this.returnContext?.failureTarget === 'QuantityInput') {
            this.process.setQuantityInput();
        }
        this.returnContext = null;
    }

    private cleanCompletedSourceFilter(): void {
        if (this.sourceFilter?.type === 'product' && !this.filteredRemainingLines.length) {
            this.sourceFilter = null;
            this.source.setUnfiltered();
        }
    }

    get canInteractWithSource(): boolean {
        return !this.disposed && this.process.isReady && this.dataStore.hasSnapshot;
    }

    get canSelectSourceRow(): boolean {
        return this.canInteractWithSource && this.source.canSelectRow;
    }

    get canSelectProduct(): boolean {
        return this.canInteractWithSource && this.source.isUnfiltered;
    }

    get stepInfo() {
        return deriveShipmentStepInfo({
            canReturnQuantity: this.canReturnQuantity,
            canReturnSelectedRow: this.canReturnDestinationProductRow,
            canReturnWholePlace: this.canReturnTransportPlaceContents,
            canTransferSelectedRow: this.canTransferSourceRow && this.selectedSourceLineId !== null,
            isWholePlaceReturn: this.returnContext?.kind === 'transport-place',
            process: this.process.state,
            quantityDirection: this.quantitySession?.direction,
            returnQuantity: this.returnContext?.kind === 'quantity' ? this.returnContext.plan.quantity : undefined,
            source: this.source.state,
            transferScope: this.transferContext?.scope.type ?? null,
        });
    }

    get canDeleteTransportPlace(): boolean {
        return this.canInteractWithDestination && this.dataStore.hasTransportPlace(this.activeTransportPlaceId);
    }

    get deleteConfirmation() {
        if (!this.deletionContext || this.deletionContext.plan.quantity === 0) {
            return null;
        }

        return this.deletionContext;
    }

    async requestDeleteTransportPlace(): Promise<void> {
        if (!this.canDeleteTransportPlace || !this.activeTransportPlaceId) {
            return;
        }

        const place = this.dataStore.getTransportPlace(this.activeTransportPlaceId)!;
        const plan = this.dataStore.planTransportPlaceDeletion(place.id);
        if (!plan.ok) {
            this.reject(
                { code: plan.code, message: 'Не удалось подготовить удаление ТМ', ok: false },
                'transport-place-deletion-failed'
            );
            return;
        }

        this.deletionContext = { number: place.number, plan: plan.value };
        if (plan.value.quantity > 0) {
            this.process.startDeleteConfirmation();
            return;
        }

        await this.performTransportPlaceDeletion();
    }

    cancelDeleteTransportPlace(): void {
        if (this.disposed || this.process.state !== 'DeleteConfirmation') {
            return;
        }

        this.deletionContext = null;
        this.process.setReady();
    }

    async confirmDeleteTransportPlace(): Promise<void> {
        if (this.disposed || this.process.state !== 'DeleteConfirmation') {
            return;
        }

        await this.performTransportPlaceDeletion();
    }

    private async performTransportPlaceDeletion(): Promise<void> {
        const context = this.deletionContext;
        if (!context) {
            return;
        }

        const description = `${context.number} (${context.plan.transportPlaceId}): ${context.plan.quantity} шт.`;
        this.process.startDeletingTransportPlace();
        this.actionHistory.append({
            description,
            level: 'info',
            title: 'Удаление ТМ',
            type: 'transport-place-deletion-requested',
        });
        const result = await this.api.deleteTransportPlace();
        if (this.disposed) {
            return;
        }

        runInAction(() => {
            const applied = result.ok ? this.dataStore.applyTransportPlaceDeletion(context.plan) : result;
            if (!applied.ok) {
                const message = 'message' in applied ? applied.message : 'Не удалось применить удаление ТМ';
                this.actionHistory.append({
                    description: `${description} · ${applied.code}`,
                    level: 'error',
                    title: message,
                    type: 'transport-place-deletion-failed',
                });
                this.alerts.publish({ code: applied.code, message, type: 'error' });
            } else {
                this.activeTransportPlaceId = this.dataStore.lastTransportPlaceId;
                this.selectedDestinationProductId = null;
                this.destination.setTransportPlaces();
                this.lastUnfilteredDestinationMode = 'TransportPlaces';
                this.actionHistory.append({
                    description,
                    level: 'success',
                    title: `Удалено ${context.number}`,
                    type: 'transport-place-deleted',
                });
            }

            this.deletionContext = null;
            this.process.setReady();
        });
    }

    get canCreateTransportPlace(): boolean {
        return !this.disposed && !this.isProcessing && this.dataStore.hasSnapshot && this.process.isReady;
    }

    get canTransferAllByFilter(): boolean {
        return !this.disposed && this.process.isReady && this.source.canTransferByFilter && this.sourceFilter !== null;
    }

    async createTransportPlace(): Promise<void> {
        if (!this.canCreateTransportPlace) {
            return;
        }

        this.creationContext = 'manual';
        await this.requestTransportPlace();
        if (!this.disposed && this.creationContext === 'manual') {
            runInAction(() => {
                this.creationContext = null;
                this.process.setReady();
            });
        }
    }

    async transferAllByFilter(): Promise<void> {
        if (!this.canTransferAllByFilter || !this.sourceFilter) {
            return;
        }

        if (this.sourceFilter.type === 'container') {
            await this.performContainerTransfer(this.sourceFilter.containerId);
            return;
        }

        await this.performProductFilterTransfer(true);
    }

    private async requestTransportPlace(): Promise<string | null> {
        const orderId = this.dataStore.orderId;

        if (!orderId) {
            return null;
        }

        this.process.startCreatingTransportPlace();

        this.actionHistory.append({ level: 'info', title: 'Создание ТМ', type: 'transport-place-creation-requested' });

        const result = await this.api.createTransportPlace(orderId);

        if (this.disposed) {
            return null;
        }

        if (!result.ok) {
            this.reject(result, 'transport-place-creation-failed');
            return null;
        }

        return runInAction(() => {
            const added = this.dataStore.addTransportPlace(result.data);

            if (!added.ok) {
                this.reject(
                    { code: added.code, message: 'Получено некорректное транспортное место', ok: false },
                    'transport-place-creation-failed'
                );
                return null;
            }

            this.activateDestinationFilter(result.data.id);
            this.actionHistory.append({
                description: result.data.number,
                level: 'success',
                title: 'ТМ создано',
                type: 'transport-place-created',
            });
            return result.data.id;
        });
    }

    private requireActiveTransportPlaceId(): string {
        const destination = this.dataStore.getTransportPlace(this.activeTransportPlaceId);

        if (!destination) {
            const message = this.dataStore.hasTransportPlaces
                ? 'Существуют ТМ, но активное транспортное место не задано'
                : 'Транспортное место отсутствует после подготовки переноса';

            if (this.transferContext?.failureTarget === 'QuantityInput') {
                this.quantityError = message;
            }
            this.finishTransfer(false);
            this.alerts.publish({ code: 'transfer-destination-invariant', message, type: 'warning' });
            throw new Error(message);
        }

        return destination.id;
    }

    private async resolveDestination(): Promise<string | null> {
        if (!this.dataStore.hasTransportPlaces) {
            this.creationContext = 'for-transfer';
            const created = await this.requestTransportPlace();

            if (this.disposed || !created) {
                return null;
            }
        }

        return this.requireActiveTransportPlaceId();
    }

    private async performContainerTransfer(containerId: string): Promise<void> {
        await this.transferGoodsToTransportPlace({ containerId, type: 'container' });
    }

    private finishTransfer(success: boolean): void {
        const context = this.transferContext;
        if (!context) {
            return;
        }

        if (this.finishCommand()) {
            this.transferContext = null;
            this.creationContext = null;
            return;
        }
        if (success) {
            this.completeSuccessfulTransfer(context.scope);
        } else if (context.failureTarget === 'QuantityInput') {
            this.quantityError ??= 'Не удалось создать транспортное место';
            this.process.setQuantityInput();
        } else {
            this.process.setReady();
        }

        this.transferContext = null;
        this.creationContext = null;
    }

    private completeSuccessfulTransfer(scope: TransferScope): void {
        const keepSelected =
            scope.type === 'quantity' &&
            this.filteredRemainingLines.some((line) => line.id === this.selectedSourceLineId);

        if (!keepSelected) {
            this.selectedSourceLineId = null;
        }

        this.cleanCompletedSourceFilter();
        this.quantitySession = null;
        this.process.setReady();
    }

    private async transferGoodsToTransportPlace(scope: TransferScope): Promise<void> {
        const eventPrefix =
            scope.type === 'container' ? 'container' : scope.type === 'quantity' ? 'quantity' : 'product';
        this.recognitionContext = null;
        this.transferContext = {
            destinationId: null,
            failureTarget: scope.type === 'quantity' ? 'QuantityInput' : 'Ready',
            scope,
        };
        this.process.startPreparingTransfer();
        this.actionHistory.append({
            description:
                scope.type === 'quantity'
                    ? `${scope.sourceLineId}: ${scope.quantity} шт.`
                    : describeTransferScope(scope),
            level: 'info',
            title: scope.type === 'container' ? 'Перенос контейнера' : 'Перенос товара',
            type: `${eventPrefix}-transfer-requested`,
        });

        const destinationId = await this.resolveDestination();
        if (this.disposed) {
            return;
        }
        if (!destinationId) {
            runInAction(() => this.finishTransfer(false));
            return;
        }

        runInAction(() => {
            this.transferContext!.destinationId = destinationId;
            this.process.startTransfer();
        });
        const result =
            scope.type === 'container' ? await this.api.transferContainer() : await this.api.transferProduct();
        if (this.disposed) {
            return;
        }

        runInAction(() => {
            if (result.ok) {
                const applied = this.applyGoodsTransfer(scope, destinationId);
                if (applied.ok) {
                    this.actionHistory.append({
                        description: destinationId,
                        level: 'success',
                        title: `Перемещено ${applied.value.quantity} шт.`,
                        type: `${eventPrefix}-transferred`,
                    });
                    this.finishTransfer(true);
                    return;
                }
                this.reject(
                    { code: applied.code, message: 'Не удалось применить перенос', ok: false },
                    `${eventPrefix}-transfer-failed`
                );
            } else {
                this.reject(result, `${eventPrefix}-transfer-failed`);
            }
            this.finishTransfer(false);
        });
    }

    private applyGoodsTransfer(scope: TransferScope, transportPlaceId: string) {
        if (scope.type === 'quantity') {
            return this.dataStore.transferScoped(
                { kind: 'line', productId: scope.productId, sourceLineId: scope.sourceLineId },
                transportPlaceId,
                scope.quantity
            );
        }

        if (scope.type === 'container') {
            return this.dataStore.transferContainer({ containerId: scope.containerId, transportPlaceId });
        }

        if (scope.type === 'product') {
            return this.dataStore.transferProductFromContainer({
                containerId: scope.containerId,
                productId: scope.productId,
                transportPlaceId,
            });
        }

        return this.dataStore.transferSourceLines(
            'sourceLineIds' in scope ? scope.sourceLineIds : [scope.sourceLineId],
            transportPlaceId
        );
    }

    get canTransferSourceRow(): boolean {
        return (
            this.canInteractWithSource &&
            this.source.canTransferByFilter &&
            (this.sourceFilter?.type === 'product' ||
                this.filteredRemainingLines.some((line) => line.id === this.selectedSourceLineId))
        );
    }

    selectSourceRow(sourceLineId: string): void {
        if (!this.canSelectSourceRow) {
            return;
        }

        const line = this.filteredRemainingLines.find((item) => item.id === sourceLineId);

        if (!line) {
            return;
        }

        this.selectedSourceLineId = line.id;
        this.actionHistory.append({
            description: line.id,
            level: 'info',
            title: 'Строка выбрана',
            type: 'source-line-selected',
        });
    }

    async transferSourceRow(): Promise<void> {
        if (!this.canTransferSourceRow) {
            return;
        }

        if (this.sourceFilter?.type === 'product') {
            await this.performProductFilterTransfer(false, true);
        } else if (this.selectedSourceLineId) {
            await this.transferGoodsToTransportPlace({ sourceLineId: this.selectedSourceLineId, type: 'line' });
        }
    }

    private async performProductFilterTransfer(all: boolean, useSelection = false): Promise<void> {
        if (this.sourceFilter?.type !== 'product') {
            return;
        }

        const lines = this.filteredRemainingLines;
        const selected = useSelection ? lines.find((line) => line.id === this.selectedSourceLineId) : undefined;
        const next = selected ?? lines[0];
        const sourceLineIds = all ? lines.map((line) => line.id) : next ? [next.id] : [];

        await this.transferGoodsToTransportPlace({
            productId: this.sourceFilter.productId,
            sourceLineIds,
            type: all ? 'product-filter' : 'product-line',
        });
    }

    private async acceptProduct(productId: string): Promise<void> {
        if (this.sourceFilter?.type === 'product' && this.sourceFilter.productId === productId) {
            await this.performProductFilterTransfer(false);
            return;
        }

        if (this.sourceFilter?.type !== 'container') {
            this.applyProductSelection(productId);
            return;
        }

        await this.transferGoodsToTransportPlace({
            containerId: this.sourceFilter.containerId,
            productId,
            type: 'product',
        });
    }

    selectProduct(productId: string): void {
        if (!this.canSelectProduct) {
            return;
        }

        this.actionHistory.append({
            description: productId,
            level: 'info',
            title: 'Выбор товара',
            type: 'product-selection-requested',
        });

        this.applyProductSelection(productId);
    }

    private applyProductSelection(productId: string): void {
        if (!this.dataStore.hasProduct(productId)) {
            this.reject({ code: 'product-not-found', message: 'Товар отсутствует в заказе', ok: false });
            return;
        }

        this.selectedSourceLineId = null;
        this.sourceFilter = { productId, type: 'product' };
        this.source.setProductFiltered();

        this.actionHistory.append({
            description: productId,
            level: 'success',
            title: 'Товар выбран',
            type: 'product-selected',
        });
    }

    selectContainer(containerId: string): void {
        if (!this.canInteractWithSource) {
            return;
        }

        this.actionHistory.append({
            description: containerId,
            level: 'info',
            title: 'Выбор контейнера',
            type: 'container-selection-requested',
        });

        const filter = this.sourceFilter;
        if (filter?.type === 'container' && filter.containerId === containerId) {
            return;
        }

        this.applyContainerSelection(containerId);
    }

    clearSourceFilter(): void {
        if (this.disposed || !this.process.isReady || !this.source.canTransferByFilter) {
            return;
        }

        this.sourceFilter = null;
        this.selectedSourceLineId = null;
        this.source.setUnfiltered();
    }

    canCommand(command: ShipmentCommand): boolean {
        if (this.disposed || !this.dataStore.hasSnapshot) {
            return false;
        }
        if (command.isCancel) {
            return this.process.isQuantityInput;
        }
        if (!this.process.isReady) {
            return false;
        }
        if (command.isQuantityTransfer) {
            return this.canTransferQuantity;
        }
        if (command.isWholePlaceReturn) {
            return (
                this.dataStore.hasTransportPlace(this.activeTransportPlaceId) &&
                this.dataStore.returnAvailable(this.activeTransportPlaceId) > 0
            );
        }
        if (command.isReturnProduct || command.isQuantityReturn) {
            return (
                this.selectedDestinationProductId !== null &&
                this.dataStore.hasTransportPlace(this.activeTransportPlaceId) &&
                this.dataStore.returnAvailable(this.activeTransportPlaceId, this.selectedDestinationProductId) > 0
            );
        }
        if (this.selectedSourceLineId || !this.sourceFilter || this.filteredRemainingLines.length === 0) {
            return false;
        }
        if (this.dataStore.hasTransportPlaces && !this.dataStore.hasTransportPlace(this.activeTransportPlaceId)) {
            return false;
        }
        if (command.isFilteredTransfer) {
            return true;
        }
        if (command.isContainerTransfer) {
            return this.sourceFilter.type === 'container';
        }

        return this.sourceFilter.type === 'product';
    }

    async command(command: ShipmentCommand): Promise<void> {
        if (this.disposed || !this.dataStore.hasSnapshot || !(this.process.isReady || this.process.isQuantityInput)) {
            return;
        }

        if (command.isCancel) {
            if (this.process.isQuantityInput) {
                this.cancelQuantity();
            }
            return;
        }

        if (this.process.isQuantityInput) {
            return;
        }

        this.actionHistory.append({
            description: command.id,
            level: 'info',
            title: 'Командный штрихкод',
            type: 'command-received',
        });

        if (!this.canCommand(command)) {
            this.reject(
                { code: 'command-unavailable', message: 'Нет подходящего выбора для команды', ok: false },
                'command-rejected'
            );
            return;
        }

        this.commandOrigin = true;

        if (command.isQuantityTransfer) {
            this.requestTransferQuantity();
            return;
        }
        if (command.isQuantityReturn) {
            this.requestReturnQuantity();
            return;
        }
        if (command.isReturnProduct) {
            await this.returnDestinationProductRow();
            return;
        }
        if (command.isWholePlaceReturn) {
            await this.returnTransportPlaceContents();
            return;
        }
        if (command.isFilteredTransfer) {
            await this.transferAllByFilter();
            return;
        }
        if (command.isContainerTransfer && this.sourceFilter?.type === 'container') {
            await this.performContainerTransfer(this.sourceFilter.containerId);
            return;
        }

        await this.performProductFilterTransfer(command.isProductTransfer);
    }

    private finishCommand(): boolean {
        if (!this.commandOrigin) {
            return false;
        }

        this.commandOrigin = false;
        this.sourceFilter = null;
        this.source.setUnfiltered();
        this.selectedSourceLineId = null;
        this.selectedDestinationProductId = null;
        this.quantitySession = null;
        this.quantityError = null;
        this.process.setReady();
        return true;
    }

    async scan(value: string): Promise<void> {
        if (this.disposed) {
            return;
        }
        const input = classifyScannerInput(value);
        if (input.type === 'command') {
            await this.command(input.command);
            return;
        }
        if (!this.process.canScan) {
            return;
        }

        const { barcode } = input;
        const resumeTarget = this.process.state as ScanResumeTarget;
        this.recognitionContext = { resumeTarget };
        this.actionHistory.append({
            description: barcode,
            level: 'info',
            title: 'Сканирование ШК',
            type: 'barcode-scanned',
        });
        this.process.startRecognition();
        const resolution = await this.api.resolveBarcode(barcode);
        if (this.disposed) {
            return;
        }

        if (!resolution.ok) {
            runInAction(() => {
                this.reject(resolution, this.dataStore.hasSnapshot ? 'source-scan-failed' : 'order-scan-failed', false);
                this.completeRecognition();
            });
            return;
        }
        await this.handleResolvedBarcode(resolution.data);
        if (!this.disposed && this.process.state === 'ResolvingBarcode') {
            this.completeRecognition();
        }
    }

    private completeRecognition(): void {
        const resumeTarget = this.recognitionContext!.resumeTarget;
        this.recognitionContext = null;
        this.process.finishRecognition(resumeTarget);
    }

    private async handleResolvedBarcode(entity: ResolvedBarcode): Promise<void> {
        if (entity.type === 'order') {
            await this.handleResolvedOrder(entity.id);
            return;
        }
        if (!this.dataStore.hasSnapshot) {
            this.reject(
                { code: 'order-barcode-required', message: 'Ожидается ШК заказа', ok: false },
                'order-scan-failed'
            );
            return;
        }
        if (entity.type === 'transport-place') {
            runInAction(() => {
                const place = this.dataStore.getTransportPlace(entity.id);
                if (!place || place.orderId !== this.dataStore.orderId) {
                    this.reject(
                        {
                            code: 'transport-place-not-found',
                            message: 'Транспортное место не найдено в текущем заказе',
                            ok: false,
                        },
                        'destination-scan-failed',
                        false,
                        entity.id
                    );
                    this.completeRecognition();
                    return;
                }

                this.activateDestinationFilter(place.id);
                this.actionHistory.append({
                    description: `${place.number} (${place.id})`,
                    level: 'success',
                    title: 'Транспортное место выбрано',
                    type: 'transport-place-selected',
                });
                this.completeRecognition();
            });
            return;
        }

        if (entity.type === 'container') {
            await this.acceptContainer(entity.id);
            return;
        }

        await this.acceptProduct(entity.id);
    }

    private warnOrderReset(orderId: string): void {
        // Prototype reset warning intentionally has no confirmation UI yet.
        // eslint-disable-next-line no-console
        console.log('Текущий заказ и контекст будут сброшены перед загрузкой заказа', orderId);
    }

    private async handleResolvedOrder(orderId: string): Promise<void> {
        if (this.dataStore.hasSnapshot) {
            this.warnOrderReset(orderId);
        }
        await this.performOrderLoading(orderId);
    }

    private async acceptContainer(containerId: string): Promise<void> {
        const filter = this.sourceFilter;

        if (filter?.type === 'container' && filter.containerId === containerId) {
            await this.confirmContainerSelection();
            return;
        }

        this.applyContainerSelection(containerId);
    }

    private async confirmContainerSelection(): Promise<void> {
        if (this.sourceFilter?.type === 'container') {
            await this.performContainerTransfer(this.sourceFilter.containerId);
        }
    }

    private applyContainerSelection(containerId: string): void {
        if (!this.dataStore.hasContainer(containerId)) {
            this.reject({ code: 'container-not-found', message: 'Контейнер не найден', ok: false });
            return;
        }

        this.selectedSourceLineId = null;
        this.sourceFilter = { containerId, type: 'container' };
        this.source.setContainerFiltered();

        this.actionHistory.append({
            description: containerId,
            level: 'success',
            title: 'Контейнер выбран',
            type: 'container-selected',
        });
    }

    async loadOrder(orderId: string): Promise<void> {
        if (this.disposed || !(this.process.isReady || this.process.state === 'WaitingForOrder')) {
            return;
        }

        await this.performOrderLoading(orderId);
    }

    private async performOrderLoading(orderId: string): Promise<void> {
        this.actionHistory.append({
            description: orderId,
            level: 'info',
            title: 'Загрузка заказа',
            type: 'order-loading-requested',
        });

        this.sourceFilter = null;
        this.selectedSourceLineId = null;
        this.selectedDestinationProductId = null;
        this.activeTransportPlaceId = null;
        this.destination.setTransportPlaces();
        this.lastUnfilteredDestinationMode = 'TransportPlaces';
        this.dataStore.clearSnapshot();
        this.source.setUnfiltered();
        this.quantitySession = null;
        this.quantityError = null;
        this.recognitionContext = null;
        this.transferContext = null;
        this.returnContext = null;
        this.process.startLoadingOrder();

        const result = await this.api.getOrder(orderId);

        if (this.disposed) {
            return;
        }
        if (!result.ok) {
            runInAction(() => {
                this.reject(result, 'order-loading-failed');
                this.process.setWaitingForOrder();
            });
            return;
        }

        // TODO: Validate order readiness before accepting the snapshot.
        runInAction(() => {
            this.dataStore.setSnapshot(result.data);
            this.actionHistory.append({
                description: result.data.order.number,
                level: 'success',
                title: 'Заказ загружен',
                type: 'order-loaded',
            });
            this.source.setUnfiltered();
            this.process.setReady();
        });
    }

    private reject(error: ApiFailure, eventType?: string, updateQuantityError = true, description?: string): void {
        const loadingOrder = !this.dataStore.hasSnapshot;
        if (this.isQuantityDialogOpen && updateQuantityError) {
            this.quantityError = error.message;
        }

        this.actionHistory.append({
            description: description ?? error.code,
            level: 'error',
            title: error.message,
            type: eventType ?? (loadingOrder ? 'order-scan-failed' : 'source-scan-failed'),
        });

        this.alerts.publish({ code: error.code, message: error.message, type: 'error' });
    }

    dispose(): void {
        this.disposed = true;
    }
}
