import { cn } from 'cn';
import { ScanBarcode } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { useRuntime } from '@/integration/environment';

import { ShipmentHeaderActions } from './shipment-header-actions';
export const ShipmentHeader = observer(() => {
    const { shipmentOrchestrator } = useRuntime();
    const isProcessing = shipmentOrchestrator.isProcessing;
    const stepInfo = shipmentOrchestrator.stepInfo;

    if (!stepInfo) {
        throw new Error(`Missing step description: ${shipmentOrchestrator.state}`);
    }

    return (
        <header className="flex w-full items-center gap-4">
            <div className="flex min-h-10.5 min-w-0 flex-1 items-center gap-2 rounded-lg border border-summary-border bg-card px-2.5 py-1.5 text-[15px] font-semibold">
                <section aria-label="Текущее действие">
                    <div
                        className={cn(
                            'flex min-w-0 items-center gap-2',
                            isProcessing ? 'text-muted-foreground' : 'text-primary'
                        )}
                        role="status"
                        title={stepInfo.title}
                    >
                        <ScanBarcode className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{stepInfo.hint}</span>
                    </div>
                </section>
                <ShipmentHeaderActions />
            </div>
        </header>
    );
});
