import { cn } from 'cn';

import type { ShipmentTotals } from '@/domain/shipment/types';

import { number } from './shared/format';

type MetricsProps = {
    remaining?: boolean;
    remainingTotals?: ShipmentTotals;
    totals: ShipmentTotals;
};

export const Metrics = (props: MetricsProps) => {
    const { remaining = false, remainingTotals, totals } = props;

    const items: { digits: number; key: keyof ShipmentTotals; label: string; unit?: string }[] = [
        { digits: 0, key: 'containers', label: 'Контейнеров' },
        { digits: 0, key: 'sku', label: 'SKU' },
        { digits: 0, key: 'units', label: 'Штук' },
        { digits: 2, key: 'boxes', label: 'Кол-во мест' },
        { digits: 2, key: 'weightKg', label: 'Вес', unit: ' кг' },
        { digits: 4, key: 'volumeM3', label: 'Объём', unit: ' м³' },
    ];

    return (
        <dl className="m-0 flex flex-wrap gap-3.5 [@media(max-width:1300px)]:gap-2.5">
            {items.map(({ digits, key, label, unit }) => (
                <div key={key} className="flex-1">
                    <dt className="mb-1.5 text-[11px] text-subtle-foreground">{label}</dt>
                    <dd
                        className={cn(
                            'font-semibold whitespace-nowrap tabular-nums',
                            remaining
                                ? 'text-[15px]'
                                : 'text-base leading-normal [@media(max-width:1300px)]:text-[14px]'
                        )}
                    >
                        {remainingTotals ? (
                            <>
                                <span className="font-normal text-muted-foreground">
                                    {number(totals[key], digits)} /{' '}
                                </span>
                                <strong>{number(remainingTotals[key], digits)}</strong>
                            </>
                        ) : (
                            number(totals[key], digits)
                        )}
                        {unit}
                    </dd>
                </div>
            ))}
        </dl>
    );
};
