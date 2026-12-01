import type { ShipmentDataStore, SourceFilter } from '@/domain/shipment/shipment-data-store';

import type {
    SourceTableMode,
    SourceContainerTableRow,
    SourceProductTableRow,
    DestinationTableMode,
    DestinationTransportPlaceTableRow,
    DestinationProductTableRow,
} from './table-types';

export function getSourceRows(
    store: ShipmentDataStore,
    mode: 'containers',
    filter?: SourceFilter | null
): SourceContainerTableRow[];

export function getSourceRows(
    store: ShipmentDataStore,
    mode: 'products',
    filter?: SourceFilter | null
): SourceProductTableRow[];

export function getSourceRows(
    store: ShipmentDataStore,
    mode: SourceTableMode,
    filter: SourceFilter | null = null
): SourceContainerTableRow[] | SourceProductTableRow[] {
    const data = store.data;
    if (!data) return [];

    const productsById = new Map(data.products.map((product) => [product.id, product]));
    const remainingLines = store.remainingLinesForFilter(filter);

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
                    containerName: data.containers.find((c) => c.id === line.containerId)?.barcode ?? line.containerId,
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

export function getDestinationRows(
    store: ShipmentDataStore,
    mode: 'transport-places',
    activeTransportPlaceId?: string | null
): DestinationTransportPlaceTableRow[];
export function getDestinationRows(
    store: ShipmentDataStore,
    mode: 'transport-place-products',
    activeTransportPlaceId?: string | null
): DestinationProductTableRow[];
export function getDestinationRows(
    store: ShipmentDataStore,
    mode: DestinationTableMode,
    activeTransportPlaceId: string | null = null
): DestinationTransportPlaceTableRow[] | DestinationProductTableRow[] {
    const data = store.data;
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
                    isActive: place.id === activeTransportPlaceId,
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

    const rows = new Map<string, DestinationProductTableRow>();
    for (const allocation of data.allocationLines) {
        if (
            (activeTransportPlaceId && allocation.transportPlaceId !== activeTransportPlaceId) ||
            allocation.quantity <= 0
        ) {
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
