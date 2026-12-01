import { Layers } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { commands } from '@/features/command-config';
import { useShortcut } from '@/features/keyboard-input';
import { useRuntime } from '@/integration/environment';
import { CreateTransportPlaceAction } from '@/pages/shipment/distribution-workspace/create-transport-place-action';
import { DeleteTransportPlaceAction } from '@/pages/shipment/distribution-workspace/delete-transport-place-action';
import { getDestinationRows } from '@/pages/shipment/distribution-workspace/table-projections';
import { shipmentShortcuts } from '@/pages/shipment/shared/shortcuts';

import { DestinationModeSelect } from './destination-mode-select';
import { DestinationProductTable } from './destination-product-table';
import { DestinationTransportPlaceTable } from './destination-transport-place-table';

export const DestinationPanel = observer(() => {
    const { shipmentOrchestrator } = useRuntime();

    useShortcut(shipmentShortcuts.clearDestinationFilter, () => shipmentOrchestrator.clearDestinationFilter(), {
        accepts: () => shipmentOrchestrator.canClearDestinationFilter,
    });

    const isFiltered = shipmentOrchestrator.destination.isFiltered;
    const isProductMode = shipmentOrchestrator.destination.canSelectProduct;
    const mode = isProductMode ? 'transport-place-products' : 'transport-places';
    const activePlace = shipmentOrchestrator.dataStore.getTransportPlace(shipmentOrchestrator.activeTransportPlaceId);
    const store = shipmentOrchestrator.dataStore;
    const places = getDestinationRows(store, 'transport-places', shipmentOrchestrator.activeTransportPlaceId);

    const products =
        isFiltered && !activePlace
            ? []
            : getDestinationRows(
                  store,
                  'transport-place-products',
                  isFiltered ? shipmentOrchestrator.activeTransportPlaceId : null
              );

    const rowCount = isProductMode ? products.length : places.length;

    const destinationTable = isProductMode ? (
        <DestinationProductTable
            filtered={isFiltered}
            rows={products}
            selectedProductId={shipmentOrchestrator.selectedDestinationProductId}
            onSelect={
                shipmentOrchestrator.canSelectDestinationProduct
                    ? (productId) => shipmentOrchestrator.selectDestinationProduct(productId)
                    : undefined
            }
        />
    ) : (
        <DestinationTransportPlaceTable
            rows={places}
            onSelect={
                shipmentOrchestrator.canSelectTransportPlace
                    ? (id) => shipmentOrchestrator.selectTransportPlace(id)
                    : undefined
            }
        />
    );

    return (
        <section
            className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-lg border border-panel-border bg-card"
            aria-labelledby="destination-title"
        >
            <header className="grid gap-2 px-4 py-2">
                <div className="flex min-h-8 flex-wrap items-center gap-2">
                    <Layers className="size-[17px] text-primary" aria-hidden="true" />
                    <h2 className="text-[14px] font-[650]" id="destination-title">
                        Транспортные места
                    </h2>
                    <Badge
                        variant="secondary"
                        className="rounded-[5px] bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                        {rowCount}
                    </Badge>
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                        {!isFiltered && (
                            <DestinationModeSelect
                                mode={mode}
                                disabled={!shipmentOrchestrator.canChangeDestinationMode}
                                onModeChange={(value) =>
                                    shipmentOrchestrator.setDestinationMode(
                                        value === 'transport-places' ? 'TransportPlaces' : 'Products'
                                    )
                                }
                            />
                        )}
                        {isFiltered && (
                            <>
                                <span className="text-xs text-muted-foreground">
                                    {activePlace?.number ?? 'ТМ не найдено'}
                                </span>
                                <Button
                                    aria-label="Сбросить фильтр ТМ"
                                    shortcut={shipmentShortcuts.clearDestinationFilter}
                                    title={commands.clearDestinationFilter.description}
                                    size="sm"
                                    variant="outline"
                                    disabled={!shipmentOrchestrator.canClearDestinationFilter}
                                    onClick={() => shipmentOrchestrator.clearDestinationFilter()}
                                >
                                    Сбросить фильтр
                                </Button>
                            </>
                        )}
                        <CreateTransportPlaceAction />
                        <DeleteTransportPlaceAction />
                    </div>
                </div>
            </header>
            <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(200px,1fr)] overflow-auto">
                {destinationTable}
            </div>
        </section>
    );
});
