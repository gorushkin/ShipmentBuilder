import { observer } from 'mobx-react-lite';

import { useRuntime } from '@/integration/environment';

import { DestinationPanel, SourcePanel, TransferActions } from './panels';
import { PartialQuantityDialog } from './partial-quantity-dialog';

export const DistributionWorkspace = observer(() => {
    const { shipmentOrchestrator } = useRuntime();

    return (
        <div className="grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)_210px_minmax(0,1fr)] gap-3.5">
            <SourcePanel />
            <TransferActions />
            <DestinationPanel />
            {shipmentOrchestrator.isQuantityDialogOpen && (
                <PartialQuantityDialog
                    context={shipmentOrchestrator.quantityContext}
                    error={shipmentOrchestrator.quantityError}
                    isProcessing={shipmentOrchestrator.isProcessing}
                    onCancel={() => shipmentOrchestrator.cancelQuantity()}
                    onConfirm={(quantity) => {
                        void shipmentOrchestrator.confirmQuantity(quantity);
                    }}
                />
            )}
        </div>
    );
});
