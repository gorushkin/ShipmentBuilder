import { useState } from 'react';

import { Box } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { commands } from '@/features/command-config';
import { useShortcut } from '@/features/keyboard-input';
import { useRuntime } from '@/integration/environment';
import { getSourceRows } from '@/pages/shipment/distribution-workspace/table-projections';
import type { SourceTableMode } from '@/pages/shipment/distribution-workspace/table-types';
import { shipmentShortcuts } from '@/pages/shipment/shared/shortcuts';

import { SourceModeSelect } from './source-mode-select';
import { SourceTable } from './source-table';

export const SourcePanel = observer(() => {
    const { shipmentOrchestrator } = useRuntime();
    const [mode, setMode] = useState<SourceTableMode>('containers');
    const store = shipmentOrchestrator.dataStore;
    const filter = shipmentOrchestrator.sourceFilter;
    const containers = getSourceRows(store, 'containers', filter);
    const products = getSourceRows(store, 'products', filter);
    const selectedContainerId = filter?.type === 'container' ? filter.containerId : null;
    const selectedContainer = store.getContainer(selectedContainerId);
    const selectedProduct = filter?.type === 'product' ? store.getProduct(filter.productId) : undefined;
    const filterLabel =
        selectedContainer?.barcode ?? (selectedProduct ? `${selectedProduct.code} — ${selectedProduct.name}` : null);
    const isProductMode = mode === 'products' || filter !== null;
    const rowCount = isProductMode ? products.length : containers.length;

    useShortcut(shipmentShortcuts.clearFilter, () => shipmentOrchestrator.clearSourceFilter());

    return (
        <section
            className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-lg border border-panel-border bg-card"
            aria-labelledby="source-title"
        >
            <header className="grid gap-2 px-4 py-2">
                <div className="flex min-h-8 flex-wrap items-center gap-2">
                    <Box className="size-[17px] text-primary" aria-hidden="true" />
                    <h2 className="text-[14px] font-[650]" id="source-title">
                        К распределению
                    </h2>
                    <Badge
                        variant="secondary"
                        className="rounded-[5px] bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                        {rowCount}
                    </Badge>
                    {!filter && <SourceModeSelect mode={mode} onModeChange={setMode} />}
                    {filterLabel && (
                        <>
                            <span className="text-xs text-muted-foreground">{filterLabel}</span>
                            <Button
                                aria-label={selectedContainer ? 'Сбросить фильтр контейнера' : 'Сбросить фильтр товара'}
                                className="ml-auto"
                                disabled={shipmentOrchestrator.isProcessing}
                                onClick={() => shipmentOrchestrator.clearSourceFilter()}
                                shortcut={shipmentShortcuts.clearFilter}
                                size="sm"
                                variant="outline"
                            >
                                {commands.clearFilter.label}
                            </Button>
                        </>
                    )}
                </div>
            </header>
            <div className="min-h-0 min-w-0 overflow-auto">
                <SourceTable containerRows={containers} isProductMode={isProductMode} productRows={products} />
            </div>
        </section>
    );
});
