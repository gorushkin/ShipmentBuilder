import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { DestinationTableMode } from '@/pages/shipment/distribution-workspace/table-types';

type DestinationModeSelectProps = {
    disabled?: boolean;
    mode: DestinationTableMode;
    onModeChange: (mode: DestinationTableMode) => void;
};

export const DestinationModeSelect = (props: DestinationModeSelectProps) => {
    const { disabled, mode, onModeChange } = props;

    const selectedLabel = mode === 'transport-places' ? 'ТМ' : 'Продукты';

    return (
        <Select
            disabled={disabled}
            value={mode}
            onValueChange={(value) => {
                if (value === 'transport-places' || value === 'transport-place-products') {
                    onModeChange(value);
                }
            }}
        >
            <SelectTrigger className="ml-auto w-[132px]" size="sm" aria-label="Режим транспортных мест">
                <SelectValue>{selectedLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="transport-places">ТМ</SelectItem>
                <SelectItem value="transport-place-products">Продукты</SelectItem>
            </SelectContent>
        </Select>
    );
};
