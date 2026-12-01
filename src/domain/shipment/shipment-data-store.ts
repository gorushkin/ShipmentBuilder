import { makeAutoObservable } from 'mobx';

import type { SourceScope } from './source-scope';
import type {
    PickingContainer,
    Product,
    RemainingLine,
    ShipmentData,
    ShipmentTotals,
    SourceLine,
    TransportPlace,
} from './types';

export type SourceFilter = { containerId: string; type: 'container' } | { productId: string; type: 'product' };

export type ProductReturnScope =
    { kind: 'place'; productId: string; transportPlaceId: string } | { kind: 'all-places'; productId: string };

export type ProductReturnPart = Readonly<{
    allocationId: string;
    quantity: number;
    sourceLineId: string;
    transportPlaceId: string;
}>;

export type ProductReturnPlan = Readonly<{
    parts: readonly ProductReturnPart[];
    quantity: number;
    scope: ProductReturnScope;
}>;

export type TransportPlaceReturnPlan = Readonly<{
    parts: readonly (ProductReturnPart & { productId: string })[];
    quantity: number;
    transportPlaceId: string;
}>;

export type DataOperationError =
    | 'source-line-not-found'
    | 'container-not-found'
    | 'product-not-found'
    | 'product-not-in-container'
    | 'quantity-invalid'
    | 'source-empty'
    | 'transport-place-empty'
    | 'transport-place-not-found'
    | 'product-not-in-transport-place';

export type DataResult<T> = { code: DataOperationError; ok: false } | { ok: true; value: T };

export interface TransferInput {
    transportPlaceId: string;
}
export interface ContainerTransferInput extends TransferInput {
    containerId: string;
}
export interface ProductTransferInput extends TransferInput {
    productId: string;
}
export interface ContainerProductTransferInput extends ProductTransferInput {
    containerId: string;
}
export interface QuantityTransferInput extends ProductTransferInput {
    quantity: number;
}
export type ReturnQuantityInput = QuantityTransferInput;
export interface TransferResult {
    quantity: number;
    sourceLineIds: string[];
    transportPlaceId: string;
}

const emptyTotals = (): ShipmentTotals => ({
    boxes: 0,
    containers: 0,
    sku: 0,
    units: 0,
    volumeM3: 0,
    weightKg: 0,
});

const copySnapshot = (data: ShipmentData): ShipmentData => {
    return {
        aggregationCodes: data.aggregationCodes.map((item) => ({
            ...item,
            markingCodeIds: [...item.markingCodeIds],
        })),
        allocationLines: data.allocationLines.map((item) => ({ ...item })),
        containers: data.containers.map((item) => ({ ...item })),
        markingCodes: data.markingCodes.map((item) => ({ ...item })),
        order: { ...data.order },
        products: data.products.map((item) => ({ ...item })),
        sourceLines: data.sourceLines.map((item) => ({ ...item })),
        transportPlaces: data.transportPlaces.map((item) => ({ ...item })),
    };
};

export class ShipmentDataStore {
    data: null | ShipmentData = null;

    constructor() {
        makeAutoObservable(this, {}, { autoBind: true });
    }

    get hasSnapshot(): boolean {
        return this.data !== null;
    }
    get hasTransportPlaces(): boolean {
        return (this.data?.transportPlaces.length ?? 0) > 0;
    }

    get orderId(): string | undefined {
        return this.data?.order.id;
    }

    getTransportPlace(id: string | null | undefined): TransportPlace | undefined {
        return this.data?.transportPlaces.find((place) => place.id === id);
    }

    hasTransportPlace(id: string | null | undefined): boolean {
        return this.getTransportPlace(id) !== undefined;
    }

    getProduct(id: string | null | undefined): Product | undefined {
        return this.data?.products.find((product) => product.id === id);
    }

    hasProduct(id: string | null | undefined): boolean {
        return this.getProduct(id) !== undefined;
    }

    getContainer(id: string | null | undefined): PickingContainer | undefined {
        return this.data?.containers.find((container) => container.id === id);
    }

    hasContainer(id: string | null | undefined): boolean {
        return this.getContainer(id) !== undefined;
    }

    get remainingLines(): RemainingLine[] {
        if (!this.data) {
            return [];
        }
        const allocated = new Map<string, number>();
        for (const item of this.data.allocationLines) {
            allocated.set(item.sourceLineId, (allocated.get(item.sourceLineId) ?? 0) + item.quantity);
        }
        return this.data.sourceLines.map((item) => ({
            ...item,
            remainingQuantity: item.quantity - (allocated.get(item.id) ?? 0),
        }));
    }

    remainingLinesForFilter(filter: SourceFilter | null): RemainingLine[] {
        return this.remainingLines.filter(
            (line) =>
                line.remainingQuantity > 0 &&
                (!filter ||
                    (filter.type === 'container'
                        ? line.containerId === filter.containerId
                        : line.productId === filter.productId))
        );
    }

    get orderTotals(): ShipmentTotals {
        return this.totals(this.data?.sourceLines ?? []);
    }
    get remainingTotals(): ShipmentTotals {
        return this.totals(this.remainingLines.map((item) => ({ ...item, quantity: item.remainingQuantity })));
    }
    get distributedUnits(): number {
        return this.data?.allocationLines.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
    }
    get distributionProgress(): number {
        return this.orderTotals.units === 0 ? 0 : (this.distributedUnits / this.orderTotals.units) * 100;
    }

    productsForTransportPlace(transportPlaceId: string | null): { productId: string; quantity: number }[] {
        if (!this.data || !transportPlaceId) {
            return [];
        }

        const result = new Map<string, number>();

        const byLine = new Map(this.data.sourceLines.map((line) => [line.id, line]));

        for (const item of this.data.allocationLines) {
            const line = byLine.get(item.sourceLineId);
            if (item.transportPlaceId === transportPlaceId && line) {
                result.set(line.productId, (result.get(line.productId) ?? 0) + item.quantity);
            }
        }

        return [...result].map(([productId, quantity]) => ({ productId, quantity }));
    }

    clearSnapshot(): void {
        this.data = null;
    }

    setSnapshot(snapshot: ShipmentData): void {
        this.data = copySnapshot(snapshot);
    }

    sourceLinesFor(scope: SourceScope): RemainingLine[] {
        const lines = this.remainingLines.filter(
            (line) =>
                line.remainingQuantity > 0 &&
                (scope.kind === 'line'
                    ? line.id === scope.sourceLineId && line.productId === scope.productId
                    : scope.kind === 'container'
                      ? line.containerId === scope.containerId &&
                        (!scope.productId || line.productId === scope.productId)
                      : line.productId === scope.productId)
        );
        return scope.kind === 'product' && scope.next ? lines.slice(0, 1) : lines;
    }

    validateSource(scope: SourceScope, quantity?: number): DataResult<RemainingLine[]> {
        if (scope.kind === 'container' && !this.data?.containers.some((x) => x.id === scope.containerId)) {
            return this.fail('container-not-found');
        }
        if ('productId' in scope && scope.productId && !this.data?.products.some((x) => x.id === scope.productId)) {
            return this.fail('product-not-found');
        }
        if (
            scope.kind === 'line' &&
            !this.data?.sourceLines.some((x) => x.id === scope.sourceLineId && x.productId === scope.productId)
        ) {
            return this.fail('source-line-not-found');
        }
        const lines = this.sourceLinesFor(scope);
        const available = lines.reduce((sum, line) => sum + line.remainingQuantity, 0);
        if (quantity !== undefined && (!Number.isInteger(quantity) || quantity < 1 || quantity > available)) {
            return this.fail('quantity-invalid');
        }
        return lines.length ? this.ok(lines) : this.fail('source-empty');
    }

    transferScoped(scope: SourceScope, transportPlaceId: string, quantity?: number): DataResult<TransferResult> {
        const checked = this.validateSource(scope, quantity);
        return checked.ok ? this.transfer(checked.value, transportPlaceId, '', 'source-empty', quantity) : checked;
    }

    transferSourceLines(sourceLineIds: string[], transportPlaceId: string): DataResult<TransferResult> {
        const ids = new Set(sourceLineIds);
        const lines = this.remainingLines.filter((line) => ids.has(line.id) && line.remainingQuantity > 0);
        if ([...ids].some((id) => !this.data?.sourceLines.some((line) => line.id === id))) {
            return this.fail('source-line-not-found');
        }

        return this.transferApprovedLines(lines, transportPlaceId);
    }

    distributedProductQuantity(productId: string): number {
        const ids = new Set(
            this.data?.sourceLines.filter((line) => line.productId === productId).map((line) => line.id)
        );

        return (
            this.data?.allocationLines.reduce(
                (sum, line) => sum + (ids.has(line.sourceLineId) && line.quantity > 0 ? line.quantity : 0),
                0
            ) ?? 0
        );
    }

    returnAvailable(transportPlaceId: string | null, productId?: string): number {
        const ids = new Set(
            this.data?.sourceLines.filter((line) => !productId || line.productId === productId).map((line) => line.id)
        );
        return (
            this.data?.allocationLines.reduce(
                (sum, line) =>
                    sum +
                    (line.transportPlaceId === transportPlaceId && ids.has(line.sourceLineId) ? line.quantity : 0),
                0
            ) ?? 0
        );
    }

    addTransportPlace(place: TransportPlace): DataResult<TransportPlace> {
        if (place.orderId !== this.data?.order.id) {
            return this.fail('transport-place-not-found');
        }

        if (!this.data.transportPlaces.some((item) => item.id === place.id)) {
            this.data.transportPlaces.push({ ...place });
        }

        return this.ok(place);
    }

    get lastTransportPlaceId(): string | null {
        const places = [...(this.data?.transportPlaces ?? [])].sort((left, right) => left.sequence - right.sequence);
        return places.at(-1)?.id ?? null;
    }

    planTransportPlaceDeletion(transportPlaceId: string): DataResult<TransportPlaceReturnPlan> {
        const plan = this.planTransportPlaceReturn(transportPlaceId);
        if (!plan.ok && plan.code === 'transport-place-empty') {
            return this.ok({ parts: [], quantity: 0, transportPlaceId });
        }

        return plan;
    }

    applyTransportPlaceDeletion(plan: TransportPlaceReturnPlan): DataResult<TransportPlaceReturnPlan> {
        const current = this.planTransportPlaceDeletion(plan.transportPlaceId);
        if (!current.ok) {
            return current;
        }
        if (
            current.value.quantity !== plan.quantity ||
            current.value.parts.length !== plan.parts.length ||
            current.value.parts.some((part, index) => {
                const expected = plan.parts[index];
                return (
                    part.allocationId !== expected.allocationId ||
                    part.productId !== expected.productId ||
                    part.sourceLineId !== expected.sourceLineId ||
                    part.transportPlaceId !== expected.transportPlaceId ||
                    part.quantity !== expected.quantity
                );
            })
        ) {
            return this.fail('quantity-invalid');
        }

        const deleted = this.deleteTransportPlace(plan.transportPlaceId);
        if (!deleted.ok) {
            return deleted;
        }

        return this.ok(plan);
    }

    deleteTransportPlace(transportPlaceId: string): DataResult<void> {
        const place = this.getTransportPlace(transportPlaceId);

        if (!this.data || !place) {
            return this.fail('transport-place-not-found');
        }

        const remaining = this.data.transportPlaces
            .filter((item) => item.id !== transportPlaceId)
            .sort((left, right) => left.sequence - right.sequence);

        this.data.allocationLines = this.data.allocationLines.filter(
            (item) => item.transportPlaceId !== transportPlaceId
        );
        this.data.transportPlaces = remaining;
        return this.ok(undefined);
    }

    transferContainer(input: ContainerTransferInput): DataResult<TransferResult> {
        const lines = this.remainingLines.filter((x) => x.containerId === input.containerId && x.remainingQuantity > 0);

        if (!this.data?.containers.some((container) => container.id === input.containerId)) {
            return this.fail('container-not-found');
        }

        if (!this.getTransportPlace(input.transportPlaceId)) {
            return this.fail('transport-place-not-found');
        }

        if (lines.length === 0) {
            return this.ok({ quantity: 0, sourceLineIds: [], transportPlaceId: input.transportPlaceId });
        }

        return this.transfer(lines, input.transportPlaceId, input.containerId, 'container-not-found');
    }

    transferProductFromContainer(input: ContainerProductTransferInput): DataResult<TransferResult> {
        const lines = this.remainingLines.filter(
            (x) => x.containerId === input.containerId && x.productId === input.productId && x.remainingQuantity > 0
        );
        if (!this.data?.containers.some((container) => container.id === input.containerId)) {
            return this.fail('container-not-found');
        }

        return this.transferApprovedLines(lines, input.transportPlaceId);
    }

    private transferApprovedLines(lines: RemainingLine[], transportPlaceId: string): DataResult<TransferResult> {
        if (!this.getTransportPlace(transportPlaceId)) {
            return this.fail('transport-place-not-found');
        }

        if (lines.length === 0) {
            return this.ok({ quantity: 0, sourceLineIds: [], transportPlaceId });
        }

        return this.transfer(lines, transportPlaceId, '', 'source-empty');
    }

    transferNextProductLine(input: ProductTransferInput): DataResult<TransferResult> {
        const line = this.remainingLines.find((x) => x.productId === input.productId && x.remainingQuantity > 0);
        return line
            ? this.transfer([line], input.transportPlaceId, input.productId, 'source-empty')
            : this.fail('source-empty');
    }

    transferProductQuantity(input: QuantityTransferInput): DataResult<TransferResult> {
        if (!Number.isInteger(input.quantity) || input.quantity < 1) {
            return this.fail('quantity-invalid');
        }
        const lines = this.remainingLines.filter((x) => x.productId === input.productId && x.remainingQuantity > 0);
        if (lines.reduce((s, x) => s + x.remainingQuantity, 0) < input.quantity) {
            return this.fail('quantity-invalid');
        }
        return this.transfer(lines, input.transportPlaceId, input.productId, 'source-empty', input.quantity);
    }

    transportPlaceContentsQuantity(transportPlaceId: string): number {
        return (
            this.data?.allocationLines.reduce(
                (sum, line) =>
                    sum + (line.transportPlaceId === transportPlaceId && line.quantity > 0 ? line.quantity : 0),
                0
            ) ?? 0
        );
    }

    planTransportPlaceReturn(transportPlaceId: string): DataResult<TransportPlaceReturnPlan> {
        if (!this.hasTransportPlace(transportPlaceId)) {
            return this.fail('transport-place-not-found');
        }

        const lines = this.data!.allocationLines.filter(
            (line) => line.transportPlaceId === transportPlaceId && line.quantity > 0
        );
        if (lines.length === 0) {
            return this.fail('transport-place-empty');
        }

        const parts: (ProductReturnPart & { productId: string })[] = [];
        for (const line of lines) {
            const source = this.data!.sourceLines.find((item) => item.id === line.sourceLineId);
            if (!source || !this.hasContainer(source.containerId)) {
                return this.fail('source-line-not-found');
            }
            if (!this.hasProduct(source.productId)) {
                return this.fail('product-not-found');
            }
            if (!Number.isSafeInteger(line.quantity)) {
                return this.fail('quantity-invalid');
            }

            parts.push({
                allocationId: line.id,
                productId: source.productId,
                quantity: line.quantity,
                sourceLineId: source.id,
                transportPlaceId,
            });
        }

        return this.ok({ parts, quantity: parts.reduce((sum, part) => sum + part.quantity, 0), transportPlaceId });
    }

    applyTransportPlaceReturn(plan: TransportPlaceReturnPlan): DataResult<TransportPlaceReturnPlan> {
        const current = this.planTransportPlaceReturn(plan.transportPlaceId);
        if (!current.ok) {
            return current;
        }
        if (
            plan.quantity !== current.value.quantity ||
            plan.parts.length !== current.value.parts.length ||
            current.value.parts.some((part, index) => {
                const expected = plan.parts[index];
                return (
                    part.allocationId !== expected.allocationId ||
                    part.productId !== expected.productId ||
                    part.sourceLineId !== expected.sourceLineId ||
                    part.transportPlaceId !== expected.transportPlaceId ||
                    part.quantity !== expected.quantity
                );
            })
        ) {
            return this.fail('quantity-invalid');
        }

        this.data!.allocationLines = this.data!.allocationLines.filter(
            (line) => line.transportPlaceId !== plan.transportPlaceId
        );
        return this.ok(plan);
    }

    returnTransportPlaceContents(transportPlaceId: string): DataResult<void> {
        const plan = this.planTransportPlaceReturn(transportPlaceId);
        if (!plan.ok) {
            return plan;
        }

        const result = this.applyTransportPlaceReturn(plan.value);
        if (!result.ok) {
            return result;
        }

        return this.ok(undefined);
    }

    returnProduct(input: ProductTransferInput): DataResult<void> {
        return this.returnQuantity({ ...input, quantity: Number.MAX_SAFE_INTEGER }, true);
    }

    returnQuantityAvailable(scope: ProductReturnScope): number {
        return this.returnQuantityLines(scope).reduce((sum, line) => sum + line.quantity, 0);
    }

    private returnQuantityLines(scope: ProductReturnScope) {
        const ids = new Set(
            this.data?.sourceLines.filter((line) => line.productId === scope.productId).map((line) => line.id)
        );

        return (
            this.data?.allocationLines.filter(
                (line) =>
                    line.quantity > 0 &&
                    ids.has(line.sourceLineId) &&
                    this.hasTransportPlace(line.transportPlaceId) &&
                    (scope.kind === 'all-places' || line.transportPlaceId === scope.transportPlaceId)
            ) ?? []
        );
    }

    planProductQuantityReturn(scope: ProductReturnScope, quantity: number): DataResult<ProductReturnPlan> {
        if (scope.kind === 'place' && !this.hasTransportPlace(scope.transportPlaceId)) {
            return this.fail('transport-place-not-found');
        }
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > this.returnQuantityAvailable(scope)) {
            return this.fail('quantity-invalid');
        }

        const parts: ProductReturnPart[] = [];
        let remaining = quantity;
        for (const line of this.returnQuantityLines(scope)) {
            if (remaining === 0) {
                break;
            }

            const amount = Math.min(line.quantity, remaining);
            parts.push({
                allocationId: line.id,
                quantity: amount,
                sourceLineId: line.sourceLineId,
                transportPlaceId: line.transportPlaceId,
            });
            remaining -= amount;
        }

        return this.ok({ parts, quantity, scope: { ...scope } });
    }

    applyProductQuantityReturn(plan: ProductReturnPlan): DataResult<ProductReturnPlan> {
        const current = this.planProductQuantityReturn(plan.scope, plan.quantity);
        if (!current.ok) {
            return current;
        }
        if (
            current.value.parts.length !== plan.parts.length ||
            current.value.parts.some((part, index) => {
                const expected = plan.parts[index];
                return (
                    part.allocationId !== expected.allocationId ||
                    part.sourceLineId !== expected.sourceLineId ||
                    part.transportPlaceId !== expected.transportPlaceId ||
                    part.quantity !== expected.quantity
                );
            })
        ) {
            return this.fail('quantity-invalid');
        }

        const amounts = new Map(plan.parts.map((part) => [part.allocationId, part.quantity]));
        // Validate the entire plan before replacing any allocation.
        this.data!.allocationLines = this.data!.allocationLines.map((line) => ({
            ...line,
            quantity: line.quantity - (amounts.get(line.id) ?? 0),
        })).filter((line) => line.quantity > 0);

        return this.ok(plan);
    }

    returnProductQuantity(input: ReturnQuantityInput): DataResult<void> {
        const plan = this.planProductQuantityReturn(
            { kind: 'place', productId: input.productId, transportPlaceId: input.transportPlaceId },
            input.quantity
        );
        if (!plan.ok) {
            return plan;
        }

        const applied = this.applyProductQuantityReturn(plan.value);
        if (!applied.ok) {
            return applied;
        }

        return this.ok(undefined);
    }

    private returnQuantity(input: ReturnQuantityInput, all: boolean): DataResult<void> {
        if (!this.getTransportPlace(input.transportPlaceId)) {
            return this.fail('transport-place-not-found');
        }
        if (!this.data || (!all && (!Number.isInteger(input.quantity) || input.quantity < 1))) {
            return this.fail('quantity-invalid');
        }
        const ids = new Set(this.data.sourceLines.filter((x) => x.productId === input.productId).map((x) => x.id));
        const lines = this.data.allocationLines.filter(
            (x) => x.transportPlaceId === input.transportPlaceId && ids.has(x.sourceLineId)
        );
        const available = lines.reduce((s, x) => s + x.quantity, 0);
        if (!available) {
            return this.fail('product-not-in-transport-place');
        }
        if (!all && input.quantity > available) {
            return this.fail('quantity-invalid');
        }
        let left = all ? available : input.quantity;
        for (const line of lines) {
            const n = Math.min(line.quantity, left);
            line.quantity -= n;
            left -= n;
        }
        this.data.allocationLines = this.data.allocationLines.filter((x) => x.quantity > 0);
        return this.ok(undefined);
    }

    private transfer(
        lines: RemainingLine[],
        transportPlaceId: string,
        _source: string,
        missing: DataOperationError,
        quantity?: number
    ): DataResult<TransferResult> {
        if (!this.data) {
            return this.fail('source-empty');
        }
        if (!this.getTransportPlace(transportPlaceId)) {
            return this.fail('transport-place-not-found');
        }
        if (!lines.length) {
            return this.fail(missing);
        }
        let left = quantity ?? lines.reduce((s, x) => s + x.remainingQuantity, 0);
        const ids: string[] = [];
        for (const line of lines) {
            if (!left) {
                break;
            }
            const n = Math.min(line.remainingQuantity, left);
            if (!n) {
                continue;
            }
            this.upsert(line.id, transportPlaceId, n);
            ids.push(line.id);
            left -= n;
        }
        return this.ok({
            quantity: quantity ?? lines.reduce((s, x) => s + x.remainingQuantity, 0),
            sourceLineIds: ids,
            transportPlaceId,
        });
    }

    private upsert(sourceLineId: string, transportPlaceId: string, quantity: number): void {
        if (!this.data) {
            return;
        }
        const existing = this.data.allocationLines.find(
            (x) => x.sourceLineId === sourceLineId && x.transportPlaceId === transportPlaceId
        );
        if (existing) {
            existing.quantity += quantity;
            return;
        }
        this.data.allocationLines.push({
            id: `${transportPlaceId}-${sourceLineId}-allocation`,
            quantity,
            sourceLineId,
            transportPlaceId,
        });
    }

    private totals(lines: SourceLine[]): ShipmentTotals {
        if (!this.data) {
            return emptyTotals();
        }
        const products = new Map(this.data.products.map((x) => [x.id, x]));
        const containers = new Set<string>(),
            sku = new Set<string>();
        const total = emptyTotals();
        for (const line of lines) {
            const p = products.get(line.productId);
            if (!p || line.quantity <= 0) {
                continue;
            }
            containers.add(line.containerId);
            sku.add(line.productId);
            total.units += line.quantity;
            total.boxes += line.quantity / p.unitsPerBox;
            total.weightKg += line.quantity * p.unitWeightKg;
            total.volumeM3 += line.quantity * p.unitVolumeM3;
        }
        total.containers = containers.size;
        total.sku = sku.size;
        return total;
    }

    private ok<T>(value: T): DataResult<T> {
        return { ok: true, value };
    }

    private fail<T>(code: DataOperationError): DataResult<T> {
        return { code, ok: false };
    }
}
