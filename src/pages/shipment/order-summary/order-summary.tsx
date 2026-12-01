import { observer } from 'mobx-react-lite';

import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { useRuntime } from '@/integration/environment';
import { number } from '@/pages/shipment/shared/format';
import { Metrics } from '@/pages/shipment/summary';

export const OrderSummary = observer(() => {
    const { shipmentOrchestrator } = useRuntime();

    const store = shipmentOrchestrator.dataStore;

    return (
        <section
            className="grid grid-cols-[180px_minmax(0,1fr)_230px] items-center gap-[22px] rounded-lg border border-summary-border bg-card px-5 py-3 [@media(max-width:1300px)]:grid-cols-[150px_minmax(0,1fr)] [@media(max-width:1300px)]:gap-3.5 [@media(max-width:1300px)]:px-4"
            aria-label="Сведения о заказе"
        >
            <div className="grid gap-1 border-r border-divider">
                <strong className="text-[14px] whitespace-nowrap">Заказ №{store.data?.order?.number ?? '—'}</strong>
                <span className="text-xs leading-normal text-muted-foreground">
                    {store.data?.order?.clientName ?? '—'}
                </span>
            </div>
            <div className="grid gap-2">
                <span className="text-[11px] text-muted-foreground">
                    Всего / <strong className="text-foreground">осталось к распределению</strong>
                </span>
                <Metrics totals={store.orderTotals} remainingTotals={store.remainingTotals} />
            </div>
            <div className="grid gap-2 border-l border-divider pl-5 [@media(max-width:1300px)]:col-span-2 [@media(max-width:1300px)]:border-l-0 [@media(max-width:1300px)]:pl-0">
                <div className="grid grid-cols-[1fr_auto] text-[11px]">
                    <span>Прогресс распределения</span>
                    <Badge variant="outline" className="border-primary-border bg-[#f7f9ff] text-primary">
                        {number(store.distributionProgress, 1)}%
                    </Badge>
                </div>
                <Progress
                    className="gap-0 [&_[data-slot=progress-track]]:bg-progress-track"
                    aria-label="Прогресс распределения"
                    value={store.distributionProgress}
                />
            </div>
        </section>
    );
});
