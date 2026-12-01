import { observer } from 'mobx-react-lite';

import { useRuntime } from '@/integration/environment';
import type {
    SourceContainerTableRow,
    SourceProductTableRow,
} from '@/pages/shipment/distribution-workspace/table-types';

import { SourceContainerTable } from './source-container-table';
import { SourceProductTable } from './source-product-table';

type SourceTableProps = {
    containerRows: SourceContainerTableRow[];
    isProductMode: boolean;
    productRows: SourceProductTableRow[];
};

export const SourceTable = observer((props: SourceTableProps) => {
    const { containerRows, isProductMode, productRows } = props;
    const { shipmentOrchestrator } = useRuntime();
    const filter = shipmentOrchestrator.sourceFilter;
    const selectedContainerId = filter?.type === 'container' ? filter.containerId : null;
    const canSelectContainer = shipmentOrchestrator.canInteractWithSource;
    const canSelectProduct = shipmentOrchestrator.canSelectProduct;
    const canSelectProductRow = shipmentOrchestrator.canSelectSourceRow;

    const selectContainer = (containerId: string) => {
        shipmentOrchestrator.selectContainer(containerId);
    };

    const selectProductRow = (row: SourceProductTableRow) => {
        if (canSelectProduct) {
            shipmentOrchestrator.selectProduct(row.id);
            return;
        }

        if (row.sourceLineId) {
            shipmentOrchestrator.selectSourceRow(row.sourceLineId);
        }
    };

    if (!isProductMode) {
        return (
            <SourceContainerTable
                rows={containerRows}
                selectedContainerId={selectedContainerId}
                onSelect={canSelectContainer ? selectContainer : undefined}
            />
        );
    }

    if (!shipmentOrchestrator.dataStore.hasSnapshot) {
        return null;
    }

    return (
        <SourceProductTable
            rows={productRows}
            selectedRowId={shipmentOrchestrator.selectedSourceLineId}
            onSelect={canSelectProductRow || canSelectProduct ? selectProductRow : undefined}
        />
    );
});
