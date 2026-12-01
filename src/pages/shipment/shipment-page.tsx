import { observer } from 'mobx-react-lite';

import { Toaster } from '@/components/ui/toast';
import { BarcodeInput } from '@/features/barcode-input';
import { useApplication } from '@/integration/environment';

import { DistributionStatus } from './distribution-status';
import { DistributionWorkspace } from './distribution-workspace';
import { OrderSummary } from './order-summary';
import { ShipmentHeader } from './shipment-header';

export const ShipmentPage = observer(() => {
    const { runtime } = useApplication();
    const { shipmentOrchestrator } = runtime;

    const scan = (value: string) => void shipmentOrchestrator.scan(value);

    const isProcessing = shipmentOrchestrator.isProcessing;

    return (
        <>
            <main
                aria-busy={isProcessing}
                className="grid h-dvh min-h-150 min-w-280 grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-2 bg-background p-4 text-[13px] text-foreground"
            >
                <ShipmentHeader />
                <OrderSummary />
                <DistributionWorkspace />
                <DistributionStatus actions={<BarcodeInput isProcessing={isProcessing} onCompleted={scan} />} />
            </main>
            <Toaster />
        </>
    );
});
