import { makeAutoObservable, reaction, runInAction, type IReactionDisposer } from 'mobx';

import { ShipmentDataStore, type SourceFilter, type DataResult } from '@/domain/shipment/shipment-data-store';
import type { ShipmentData, TransportPlace } from '@/domain/shipment/types';
import { ActionHistoryStore } from '@/features/action-history';
import { noopAlertService, type AlertService } from '@/features/application-alerts';
import type { ResolvedScanEvent, ScanFeedback, ScanSelection, ScanSourceContext } from '@/features/scan-machine';
import type { Operation, WorkflowCommand, SourceScope } from '@/features/scan-machine/commands';
import { executionStates, ShipmentStateMachine, type ShipmentState } from '@/features/state-machine/legacy';

import type {
    DestinationProductTableRow,
    DestinationTableMode,
    DestinationTransportPlaceTableRow,
    SourceContainerTableRow,
    SourceProductTableRow,
    SourceTableMode,
} from './table-projections';

export type ShipmentSnapshotLoader = () => Promise<ShipmentData>;
type QuantityRequest = { operation: Operation; transportPlaceId: string | null };

export class ScannerWorkflowOrchestrator {
    readonly machine: ShipmentStateMachine;
    private readonly dataStore: ShipmentDataStore;
    private readonly loader: ShipmentSnapshotLoader;
    private readonly alerts: AlertService;
    readonly actionHistory: ActionHistoryStore;
    private disposed = false;
    private disposer: IReactionDisposer | null = null;
    private historyOrderId: string | null = null;
    private started = false;
    private lifecycleId = 0;
    private transportPlaceSequence = 0;
    sourceMode: SourceTableMode = 'containers';
    transportPlaceScanRevision = 0;
    activeTransportPlaceId: string | null = null;
    selectedDestinationProductId: string | null = null;
    selectedSourceLineId: string | null = null;
    selectedSource: ScanSelection | null = null;
    source: ScanSourceContext = { kind: 'none' };
    feedback: ScanFeedback = { kind: 'info', message: 'Сканируйте контейнер или товар' };
    private quantityRequest: QuantityRequest | null = null;

    constructor(
        machine: ShipmentStateMachine,
        dataStore: ShipmentDataStore,
        loader: ShipmentSnapshotLoader,
        alerts: AlertService = noopAlertService,
        actionHistory: ActionHistoryStore = new ActionHistoryStore()
    ) {
        this.machine = machine;
        this.dataStore = dataStore;
        this.loader = loader;
        this.alerts = alerts;
        this.actionHistory = actionHistory;
        makeAutoObservable<this, 'dataStore' | 'loader' | 'alerts' | 'disposer'>(
            this,
            {
                actionHistory: false,
                alerts: false,
                dataStore: false,
                disposer: false,
                loader: false,
                machine: false,
            },
            { autoBind: true }
        );
    }

    start(): void {
        if (this.started) return;
        this.disposed = false;
        this.started = true;
        const lifecycleId = ++this.lifecycleId;
        // History tracks externally supplied snapshots; operations never run from reactions.
        this.disposer = reaction(
            () => this.order?.id,
            () => this.initializeHistory()
        );
        if (this.dataStore.hasSnapshot) {
            if (this.state === 'WaitingForOrder') {
                this.machine.setOrderLoading();
                this.machine.setAwaitingScan();
            }
            this.initializeHistory();
            this.selectInitialPlace();
        } else {
            if (this.state === 'WaitingForOrder') this.machine.setOrderLoading();
            void this.load(lifecycleId);
        }
    }

    dispose(): void {
        this.disposed = true;
        this.started = false;
        this.lifecycleId += 1;
        this.disposer?.();
        this.disposer = null;
    }

    get state() {
        return this.machine.state;
    }
    get isBusy() {
        return executionStates.some((state) => state === this.state) || this.state === 'OrderLoading';
    }
    get isWaiting() {
        return this.state === 'QuantityInput' || this.state === 'ReturnQuantityInput';
    }
    get order() {
        return this.dataStore.data?.order;
    }
    get orderTotals() {
        return this.dataStore.orderTotals;
    }
    get remainingTotals() {
        return this.dataStore.remainingTotals;
    }
    get distributedUnits() {
        return this.dataStore.distributedUnits;
    }
    get distributionProgress() {
        return this.dataStore.distributionProgress;
    }
    get hasSnapshot() {
        return this.dataStore.hasSnapshot;
    }
    sourceFilter: SourceFilter | null = null;
    get sourceScope(): SourceScope | null {
        if (this.selectedSourceLineId && this.selectedSource?.kind === 'product')
            return {
                kind: 'line',
                productId: this.selectedSource.productId,
                sourceLineId: this.selectedSourceLineId,
            };
        return this.source.kind === 'none' ? null : { ...this.source };
    }
    get selectedTransferCommand(): WorkflowCommand {
        return this.state === 'ContainerSelected' ? 'transfer-container' : 'transfer-next-product-line';
    }
    setSourceMode(mode: SourceTableMode): void {
        if (!this.isBusy && !this.isWaiting) this.sourceMode = mode;
    }

    selectContainer(containerId: string): void {
        if (!this.acceptsSelection()) return;
        if (!this.dataStore.data?.containers.some((item) => item.id === containerId)) {
            this.reject('Контейнер не найден');
            return;
        }
        this.machine.setContainerSelected();
        this.source = { containerId, kind: 'container' };
        this.selectedSource = { ...this.source };
        this.selectedSourceLineId = null;
        this.sourceFilter = { containerId, type: 'container' };
        this.sourceMode = 'products';
        this.selectionFeedback();
    }

    selectProduct(productId: string): void {
        if (!this.acceptsSelection()) return;
        if (!this.dataStore.data?.products.some((item) => item.id === productId)) {
            this.reject('Товар не найден');
            return;
        }
        // Product summary selection establishes a product filter; individual rows retain list context.
        this.machine.setProductSelected();
        this.source = { kind: 'product', productId };
        this.selectedSource = { ...this.source };
        this.selectedSourceLineId = null;
        this.sourceFilter = { productId, type: 'product' };
        this.sourceMode = 'products';
        this.selectionFeedback();
        if (!this.dataStore.remainingLines.some((line) => line.productId === productId && line.remainingQuantity > 0))
            this.reject('Весь товар уже распределён');
    }

    selectSourceLine(sourceLineId: string): void {
        if (!this.acceptsSelection()) return;
        const line = this.dataStore.remainingLines.find(
            (item) => item.id === sourceLineId && item.remainingQuantity > 0
        );
        if (!line) {
            this.reject('Нет остатка в выбранной строке');
            return;
        }
        if (
            this.state !== 'ContainerSelected' &&
            this.state !== 'ProductSelected' &&
            this.state !== 'ProductRowSelected'
        )
            return;
        if (
            (this.source.kind === 'container' && line.containerId !== this.source.containerId) ||
            (this.source.kind === 'product' && line.productId !== this.source.productId)
        ) {
            this.reject('Строка отсутствует в выбранном списке');
            return;
        }
        this.machine.setProductRowSelected();
        this.selectedSource = {
            containerId: this.source.kind === 'container' ? this.source.containerId : undefined,
            kind: 'product',
            productId: line.productId,
        };
        this.selectedSourceLineId = sourceLineId;
        this.selectionFeedback();
    }

    selectDestinationProduct(productId: string): void {
        if (!this.acceptsSelection()) return;
        if (!this.dataStore.returnAvailable(this.activeTransportPlaceId, productId)) {
            this.reject('Товар отсутствует в активном транспортном месте');
            return;
        }
        this.selectedDestinationProductId = productId;
        this.selectionFeedback();
    }

    selectTransportPlace(transportPlaceId: string): boolean {
        if (!this.acceptsSelection()) return false;
        if (!this.dataStore.data?.transportPlaces.some((item) => item.id === transportPlaceId)) {
            this.reject('Транспортное место не найдено');
            return false;
        }
        this.activeTransportPlaceId = transportPlaceId;
        this.selectedDestinationProductId = null;
        this.selectionFeedback();
        return true;
    }

    clearSourceFilter(): void {
        if (!this.acceptsSelection()) return;
        // Clearing the table filter changes the view only; it does not cancel the selected source.
        this.sourceFilter = null;
    }

    private acceptsSelection(): boolean {
        return this.started && this.hasSnapshot && !this.isBusy && !this.isWaiting;
    }
    private selectionFeedback(): void {
        this.feedback = { kind: 'info', message: 'Выбор обновлён' };
    }
    private reject(message: string): void {
        this.feedback = { kind: 'error', message };
        this.actionHistory.append({ level: 'error', title: message, type: 'workflow-rejected' });
    }

    send(event: ResolvedScanEvent): void {
        if (event.type === 'command-scanned') {
            this.command(event.command);
            return;
        }
        if (!this.acceptsSelection()) return;
        switch (event.type) {
            case 'container-scanned':
                if (
                    this.state === 'ContainerSelected' &&
                    this.source.kind === 'container' &&
                    this.source.containerId === event.containerId
                )
                    this.command('transfer-container');
                else this.selectContainer(event.containerId);
                return;
            case 'product-scanned':
                if (this.state === 'ContainerSelected' && this.source.kind === 'container') {
                    const line = this.dataStore.sourceLinesFor({
                        ...this.source,
                        productId: event.productId,
                    })[0];
                    if (!line) {
                        this.reject('Товар отсутствует в выбранном контейнере или нет остатка');
                        return;
                    }
                    this.perform(
                        {
                            kind: 'transfer',
                            scope: { kind: 'line', productId: line.productId, sourceLineId: line.id },
                        },
                        () => this.machine.setContainerProductMoving()
                    );
                } else if (
                    this.state === 'ProductSelected' &&
                    this.source.kind === 'product' &&
                    this.source.productId === event.productId
                )
                    this.command('transfer-next-product-line');
                else this.selectProduct(event.productId);
                return;
            case 'transport-place-scanned':
                if (this.selectTransportPlace(event.transportPlaceId)) this.transportPlaceScanRevision += 1;
        }
    }

    barcodeUnknown(reason: 'ambiguous' | 'unknown' = 'unknown'): void {
        if (!this.acceptsSelection()) return;
        const issue = {
            code: reason === 'ambiguous' ? 'barcode-ambiguous' : 'barcode-unrecognized',
            message: reason === 'ambiguous' ? 'ШК неоднозначен' : 'ШК не распознан',
            type: 'error' as const,
        };
        this.feedback = { kind: 'error', message: issue.message };
        this.actionHistory.append({ level: 'error', title: issue.message, type: issue.code });
        this.alerts.publish(issue);
    }

    private commandOperation(
        command: WorkflowCommand
    ): { enter: () => void; operation: Operation; target: ShipmentState } | null {
        const source = this.source;
        switch (command) {
            case 'transfer-container':
                return this.state === 'ContainerSelected' && source.kind === 'container'
                    ? {
                          enter: () => this.machine.setContainerMoving(),
                          operation: { kind: 'transfer', scope: { ...source } },
                          target: 'ContainerMoving',
                      }
                    : null;
            case 'transfer-filtered':
            case 'transfer-product':
                if (command === 'transfer-product' && this.state !== 'ProductSelected') return null;
                return (this.state === 'ContainerSelected' || this.state === 'ProductSelected') &&
                    source.kind !== 'none'
                    ? {
                          enter:
                              source.kind === 'container'
                                  ? () => this.machine.setContainerFilterMoving()
                                  : () => this.machine.setProductFilterMoving(),
                          operation: { kind: 'transfer', scope: { ...source } },
                          target: source.kind === 'container' ? 'ContainerFilterMoving' : 'ProductFilterMoving',
                      }
                    : null;
            case 'transfer-next-product-line':
            case 'transfer-source-line':
                return this.state === 'ProductSelected' && source.kind === 'product'
                    ? {
                          enter: () => this.machine.setSelectedProductMoving(),
                          operation: { kind: 'transfer', scope: { ...source, next: true } },
                          target: 'SelectedProductMoving',
                      }
                    : null;
            case 'return-transport-place':
                return {
                    enter: () => this.machine.setTransportPlaceFilterReturning(),
                    operation: { kind: 'return' },
                    target: 'TransportPlaceFilterReturning',
                };
            case 'return-product':
                return this.selectedDestinationProductId
                    ? {
                          enter: () => this.machine.setTransportPlaceRowReturning(),
                          operation: { kind: 'return', productId: this.selectedDestinationProductId },
                          target: 'TransportPlaceRowReturning',
                      }
                    : null;
            default:
                return null;
        }
    }

    canCommand(command: WorkflowCommand): boolean {
        if (!this.started || !this.hasSnapshot || this.isBusy) return false;
        if (command === 'cancel') return this.isWaiting;
        if (this.isWaiting) return false;
        if (command === 'request-transfer-quantity')
            return (
                this.state === 'ProductRowSelected' &&
                Boolean(this.sourceScope && this.dataStore.validateSource(this.sourceScope).ok)
            );
        if (command === 'request-return-quantity')
            return Boolean(
                this.machine.canTransition('ReturnQuantityInput') &&
                this.selectedDestinationProductId &&
                this.dataStore.returnAvailable(this.activeTransportPlaceId, this.selectedDestinationProductId)
            );
        const request = this.commandOperation(command);
        return Boolean(
            request &&
            this.machine.canTransition(request.target) &&
            !this.validateOperation(request.operation, this.activeTransportPlaceId)
        );
    }

    command(command: WorkflowCommand): void {
        if (!this.started || this.isBusy) return;
        if (command === 'cancel') {
            if (this.isWaiting) {
                this.machine.restore();
                this.quantityRequest = null;
                this.feedback = { kind: 'info', message: 'Операция отменена' };
            }
            return;
        }
        if (this.isWaiting) return;
        if (!this.canCommand(command)) {
            this.reject('Нет подходящего выбора для команды');
            return;
        }
        if (command === 'request-transfer-quantity' || command === 'request-return-quantity') {
            const operation: Operation =
                command === 'request-transfer-quantity'
                    ? { kind: 'transfer', scope: this.sourceScope! }
                    : { kind: 'return', productId: this.selectedDestinationProductId! };
            this.machine.saveWorkingStep();
            try {
                if (command === 'request-transfer-quantity') this.machine.setQuantityInput();
                else this.machine.setReturnQuantityInput();
            } catch (error) {
                this.machine.discardSaved();
                throw error;
            }
            this.quantityRequest = { operation, transportPlaceId: this.activeTransportPlaceId };
            this.feedback = {
                kind: 'info',
                message: operation.kind === 'return' ? 'Введите количество возврата' : 'Введите количество',
            };
            return;
        }
        const request = this.commandOperation(command);
        if (request) this.perform(request.operation, request.enter);
    }

    get quantityContext() {
        const request = this.quantityRequest;
        if (!request) return null;
        const op = request.operation;
        const productId = op.kind === 'return' ? op.productId : op.scope.productId;
        const product = this.dataStore.data?.products.find((item) => item.id === productId);
        if (!product) return null;
        const maximum =
            op.kind === 'return'
                ? this.dataStore.returnAvailable(request.transportPlaceId, productId)
                : this.dataStore.sourceLinesFor(op.scope).reduce((sum, line) => sum + line.remainingQuantity, 0);
        return { maximum, product };
    }

    submitQuantity(quantity: number): void {
        const request = this.quantityRequest;
        if (!this.started || !this.isWaiting || !request) return;
        const operation = { ...request.operation, quantity };
        const error = this.validateOperation(operation, request.transportPlaceId);
        if (error) {
            this.reject(error);
            return;
        }
        this.perform(
            operation,
            operation.kind === 'return'
                ? () => this.machine.setTransportPlaceQuantityReturning()
                : () => this.machine.setQuantityMoving(),
            request.transportPlaceId
        );
    }

    private perform(operation: Operation, enter: () => void, transportPlaceId = this.activeTransportPlaceId): void {
        if (!this.started || this.disposed) return;
        const error = this.validateOperation(operation, transportPlaceId);
        if (error) {
            this.reject(error);
            return;
        }
        enter();
        this.feedback = { kind: 'processing', message: 'Обработка…' };
        this.execute(operation, transportPlaceId);
    }
    private validateOperation(operation: Operation, transportPlaceId: string | null): string | null {
        if (transportPlaceId && !this.dataStore.data?.transportPlaces.some((p) => p.id === transportPlaceId))
            return 'Транспортное место не найдено';
        if (operation.kind === 'transfer') {
            const result = this.dataStore.validateSource(operation.scope, operation.quantity);
            return result.ok
                ? null
                : result.code === 'quantity-invalid'
                  ? 'Некорректное количество или недостаточный остаток'
                  : 'Нет доступного остатка для переноса';
        }
        if (!transportPlaceId) return 'Транспортное место не выбрано';
        const available = this.dataStore.returnAvailable(transportPlaceId, operation.productId);
        if (!available) return 'В транспортном месте нет выбранного товара или оно пусто';
        if (
            operation.quantity !== undefined &&
            (!Number.isInteger(operation.quantity) || operation.quantity < 1 || operation.quantity > available)
        )
            return 'Некорректное количество или недостаточный остаток';
        return null;
    }
    private execute(operation: Operation, destination: string | null): void {
        let transportPlaceId = destination;
        try {
            const error = this.validateOperation(operation, transportPlaceId);
            if (error) throw new Error(error);
            if (!transportPlaceId) {
                const created = this.createLegacyTransportPlace();
                if (!created.ok) throw new Error('Не удалось создать транспортное место');
                transportPlaceId = created.value.id;
                this.recordPlaceCreated(created.value.number);
            }
            const returnedQuantity =
                operation.kind === 'return'
                    ? (operation.quantity ?? this.dataStore.returnAvailable(transportPlaceId, operation.productId))
                    : 0;
            const result =
                operation.kind === 'transfer'
                    ? this.dataStore.transferScoped(operation.scope, transportPlaceId, operation.quantity)
                    : !operation.productId
                      ? this.dataStore.returnTransportPlaceContents(transportPlaceId)
                      : operation.quantity === undefined
                        ? this.dataStore.returnProduct({ productId: operation.productId, transportPlaceId })
                        : this.dataStore.returnProductQuantity({
                              productId: operation.productId,
                              quantity: operation.quantity,
                              transportPlaceId,
                          });
            if (!result.ok) throw new Error('Операция не выполнена: ' + result.code);
            const placeNumber = this.placeNumber(transportPlaceId);
            const quantity = result.value && 'quantity' in result.value ? result.value.quantity : returnedQuantity;
            this.actionHistory.append({
                description: this.operationDescription(operation),
                level: 'success',
                title:
                    operation.kind === 'transfer'
                        ? `Перемещено ${quantity} шт. в ${placeNumber}`
                        : `Возвращено ${quantity} шт. из ${placeNumber}`,
                type: operation.kind,
            });
            this.finishOperation(transportPlaceId, {
                kind: 'info',
                message: operation.kind === 'return' ? 'Возврат выполнен' : 'Перенос выполнен',
            });
        } catch (error) {
            this.actionHistory.append({
                level: 'error',
                title: error instanceof Error ? error.message : 'Не удалось выполнить операцию',
                type: 'operation-failed',
            });
            this.finishOperation(transportPlaceId, {
                kind: 'error',
                message: error instanceof Error ? error.message : 'Не удалось выполнить операцию',
            });
        }
    }

    private finishOperation(transportPlaceId: string | null, feedback: ScanFeedback): void {
        if (transportPlaceId) {
            this.activeTransportPlaceId = transportPlaceId;
        }
        this.source = { kind: 'none' };
        this.selectedSource = null;
        this.selectedSourceLineId = null;
        this.selectedDestinationProductId = null;
        this.quantityRequest = null;
        this.sourceFilter = null;
        if (this.state === 'ContainerFilterMoving') {
            this.machine.setContainerSelected();
        }
        this.machine.setAwaitingScan();
        this.machine.discardSaved();
        this.feedback = feedback;
    }

    get sourceFilterLabel(): null | string {
        const filter = this.sourceFilter;
        const data = this.dataStore.data;
        if (!filter || !data) return null;
        return filter.type === 'container'
            ? (data.containers.find((item) => item.id === filter.containerId)?.barcode ?? filter.containerId)
            : (data.products.find((item) => item.id === filter.productId)?.code ?? filter.productId);
    }

    private createLegacyTransportPlace(): DataResult<TransportPlace> {
        const order = this.dataStore.data?.order;
        if (!order) {
            return { code: 'source-empty', ok: false };
        }

        const sequence = ++this.transportPlaceSequence;
        const suffix = String(sequence).padStart(3, '0');
        return this.dataStore.addTransportPlace({
            barcode: `ТМ-${suffix}`,
            id: `${order.id}-TP-${suffix}`,
            number: `ТМ-${suffix}`,
            orderId: order.id,
            scanBarcode: `ТМ-${suffix}`,
            sequence,
        });
    }

    createTransportPlace(): null | string {
        if (!this.acceptsSelection()) return null;
        const result = this.createLegacyTransportPlace();
        if (!result.ok) return null;
        this.recordPlaceCreated(result.value.number);
        this.selectTransportPlace(result.value.id);
        return result.value.id;
    }

    canDeleteTransportPlace(transportPlaceId: string | null): boolean {
        return Boolean(
            this.acceptsSelection() &&
            transportPlaceId &&
            this.dataStore.data?.transportPlaces.some((place) => place.id === transportPlaceId)
        );
    }

    deleteTransportPlace(transportPlaceId: string): boolean {
        if (!this.canDeleteTransportPlace(transportPlaceId)) return false;
        const number = this.placeNumber(transportPlaceId);
        const quantity = this.dataStore.returnAvailable(transportPlaceId);
        const result = this.dataStore.deleteTransportPlace(transportPlaceId);
        if (!result.ok) return false;
        this.actionHistory.append({
            description: `Возвращено товаров: ${quantity} шт.`,
            level: 'success',
            title: `Удалено ${number}`,
            type: 'transport-place-deleted',
        });
        this.activeTransportPlaceId = this.dataStore.data?.transportPlaces.at(-1)?.id ?? null;
        this.selectedDestinationProductId = null;
        this.feedback = { kind: 'info', message: 'Транспортное место удалено' };
        return true;
    }

    getSourceRows(mode: 'containers'): SourceContainerTableRow[];
    getSourceRows(mode: 'products'): SourceProductTableRow[];
    getSourceRows(mode: SourceTableMode): SourceContainerTableRow[] | SourceProductTableRow[] {
        const data = this.dataStore.data;
        if (!data) return [];

        const productsById = new Map(data.products.map((product) => [product.id, product]));
        const filter = this.sourceFilter;
        const remainingLines = this.dataStore.remainingLines.filter(
            (line) =>
                line.remainingQuantity > 0 &&
                (!filter ||
                    (filter.type === 'container'
                        ? line.containerId === filter.containerId
                        : line.productId === filter.productId))
        );

        if (mode === 'containers') {
            const rows = new Map<
                string,
                {
                    boxes: number;
                    id: string;
                    isMarked: boolean;
                    name: string;
                    products: Set<string>;
                    units: number;
                    volume: number;
                }
            >();
            const containersById = new Map(data.containers.map((item) => [item.id, item]));

            for (const line of remainingLines) {
                const container = containersById.get(line.containerId);
                const product = productsById.get(line.productId);
                if (!container || !product) continue;

                const row = rows.get(container.id) ?? {
                    boxes: 0,
                    id: container.id,
                    isMarked: false,
                    name: container.barcode,
                    products: new Set<string>(),
                    units: 0,
                    volume: 0,
                };
                row.isMarked ||= product.isMarked;
                row.products.add(product.id);
                row.units += line.remainingQuantity;
                row.boxes += line.remainingQuantity / product.unitsPerBox;
                row.volume += line.remainingQuantity * product.unitVolumeM3;
                rows.set(container.id, row);
            }

            return [...rows.values()]
                .map(({ products, ...row }) => ({ ...row, sku: products.size }))
                .sort((left, right) => left.name.localeCompare(right.name));
        }

        if (filter) {
            return remainingLines.flatMap((line) => {
                const product = productsById.get(line.productId);
                if (!product) return [];
                return [
                    {
                        boxes: line.remainingQuantity / product.unitsPerBox,
                        code: product.code,
                        containerName:
                            data.containers.find((c) => c.id === line.containerId)?.barcode ?? line.containerId,
                        containers: 1,
                        id: line.id,
                        isMarked: product.isMarked,
                        name: product.name,
                        productId: product.id,
                        sourceLineId: line.id,
                        units: line.remainingQuantity,
                    },
                ];
            });
        }

        const rows = new Map<
            string,
            {
                boxes: number;
                code: string;
                containers: Set<string>;
                id: string;
                isMarked: boolean;
                name: string;
                units: number;
            }
        >();
        for (const line of remainingLines) {
            const product = productsById.get(line.productId);
            if (!product) continue;
            const row = rows.get(product.id) ?? {
                boxes: 0,
                code: product.code,
                containers: new Set<string>(),
                id: product.id,
                isMarked: product.isMarked,
                name: product.name,
                units: 0,
            };
            row.units += line.remainingQuantity;
            row.boxes += line.remainingQuantity / product.unitsPerBox;
            row.containers.add(line.containerId);
            rows.set(product.id, row);
        }

        return [...rows.values()]
            .map(({ containers, ...row }) => ({ ...row, containers: containers.size }))
            .sort((left, right) => left.code.localeCompare(right.code));
    }

    getDestinationRows(mode: 'transport-places'): DestinationTransportPlaceTableRow[];
    getDestinationRows(mode: 'transport-place-products'): DestinationProductTableRow[];
    getDestinationRows(mode: DestinationTableMode): DestinationTransportPlaceTableRow[] | DestinationProductTableRow[] {
        const data = this.dataStore.data;
        if (!data) return [];

        const productsById = new Map(data.products.map((product) => [product.id, product]));
        const sourceLinesById = new Map(data.sourceLines.map((line) => [line.id, line]));

        if (mode === 'transport-places') {
            const rows = new Map<
                string,
                {
                    boxes: number;
                    id: string;
                    isActive: boolean;
                    isMarked: boolean;
                    name: string;
                    products: Set<string>;
                    sequence: number;
                    units: number;
                    volume: number;
                }
            >(
                data.transportPlaces.map((place) => [
                    place.id,
                    {
                        boxes: 0,
                        id: place.id,
                        isActive: place.id === this.activeTransportPlaceId,
                        isMarked: false,
                        name: place.number,
                        products: new Set<string>(),
                        sequence: place.sequence,
                        units: 0,
                        volume: 0,
                    },
                ])
            );

            for (const allocation of data.allocationLines) {
                if (allocation.quantity <= 0) continue;
                const row = rows.get(allocation.transportPlaceId);
                const sourceLine = sourceLinesById.get(allocation.sourceLineId);
                const product = sourceLine ? productsById.get(sourceLine.productId) : undefined;
                if (!row || !product) continue;
                row.isMarked ||= product.isMarked;
                row.products.add(product.id);
                row.units += allocation.quantity;
                row.boxes += allocation.quantity / product.unitsPerBox;
                row.volume += allocation.quantity * product.unitVolumeM3;
            }

            return [...rows.values()]
                .sort((left, right) => left.sequence - right.sequence)
                .map(({ products, sequence, ...row }) => ({ ...row, sku: products.size }));
        }

        const activeTransportPlaceId = this.activeTransportPlaceId;
        if (!activeTransportPlaceId) return [];

        const rows = new Map<string, DestinationProductTableRow>();
        for (const allocation of data.allocationLines) {
            if (allocation.transportPlaceId !== activeTransportPlaceId || allocation.quantity <= 0) {
                continue;
            }
            const sourceLine = sourceLinesById.get(allocation.sourceLineId);
            const product = sourceLine ? productsById.get(sourceLine.productId) : undefined;
            if (!product) continue;
            const row = rows.get(product.id) ?? {
                boxes: 0,
                code: product.code,
                id: product.id,
                isMarked: product.isMarked,
                name: product.name,
                units: 0,
            };
            row.units += allocation.quantity;
            row.boxes += allocation.quantity / product.unitsPerBox;
            rows.set(product.id, row);
        }

        return [...rows.values()].sort((left, right) => left.code.localeCompare(right.code));
    }

    private initializeHistory(): void {
        const orderId = this.order?.id;
        if (!orderId || this.historyOrderId === orderId) return;
        this.historyOrderId = orderId;
        this.actionHistory.reset();
        this.actionHistory.append({
            description: 'Товары ожидают распределения',
            level: 'success',
            title: 'Заказ проверен.',
            type: 'order-loaded',
        });
    }

    private recordPlaceCreated(number: string): void {
        this.actionHistory.append({
            level: 'success',
            title: `Создано ${number}`,
            type: 'transport-place-created',
        });
    }

    private placeNumber(id: string): string {
        return this.dataStore.data?.transportPlaces.find((place) => place.id === id)?.number ?? id;
    }

    private operationDescription(operation: Operation): string {
        const snapshot = this.dataStore.data;
        const productId = operation.kind === 'return' ? operation.productId : operation.scope.productId;
        const product = snapshot?.products.find((item) => item.id === productId);
        if (product) return `${product.code} · ${product.name}`;
        if (operation.kind === 'transfer' && operation.scope.kind === 'container') {
            const containerId = operation.scope.containerId;
            return `Контейнер ${snapshot?.containers.find((item) => item.id === containerId)?.barcode ?? containerId}`;
        }
        return 'Все товары транспортного места';
    }

    private selectInitialPlace(): void {
        this.activeTransportPlaceId =
            this.activeTransportPlaceId ?? this.dataStore.data?.transportPlaces[0]?.id ?? null;
    }

    private async load(lifecycleId: number): Promise<void> {
        try {
            const snapshot = await this.loader();
            runInAction(() => {
                if (this.disposed || lifecycleId !== this.lifecycleId) return;
                this.sourceFilter = null;
                this.dataStore.setSnapshot(snapshot);
                this.transportPlaceSequence = Math.max(0, ...snapshot.transportPlaces.map((place) => place.sequence));
                this.initializeHistory();
                this.selectInitialPlace();
                this.machine.setAwaitingScan();
            });
        } catch {
            runInAction(() => {
                if (this.disposed || lifecycleId !== this.lifecycleId) return;
                this.machine.setWaitingForOrder();
                this.reject('Не удалось загрузить заказ');
            });
        }
    }
}
