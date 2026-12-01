import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { SourceTableMode } from '@/pages/shipment/distribution-workspace/table-types';

type SourceModeSelectProps = {
    mode: SourceTableMode;
    onModeChange: (mode: SourceTableMode) => void;
};

export const SourceModeSelect = (props: SourceModeSelectProps) => {
    const { mode, onModeChange } = props;

    const selectedLabel = mode === 'containers' ? 'Контейнеры' : 'Товары';

    return (
        <Select
            value={mode}
            onValueChange={(value) => {
                if (value === 'containers' || value === 'products') {
                    onModeChange(value);
                }
            }}
        >
            <SelectTrigger className="ml-auto w-[132px]" size="sm" aria-label="Режим источника">
                <SelectValue>{selectedLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="containers">Контейнеры</SelectItem>
                <SelectItem value="products">Товары</SelectItem>
            </SelectContent>
        </Select>
    );
};
