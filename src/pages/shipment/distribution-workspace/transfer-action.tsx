import { ArrowLeft, ArrowRight } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Button } from '@/components/ui/button';
import { useShortcut } from '@/features/keyboard-input';
import type { ShipmentCommand } from '@/features/shipment-orchestrator/command-input';
import { useRuntime } from '@/integration/environment';

type TransferActionProps = {
    command: ShipmentCommand;
    label: string;
    shortcut: string;
    title: string;
};

export const TransferAction = observer((props: TransferActionProps) => {
    const { command, label, shortcut, title } = props;
    const { shipmentOrchestrator } = useRuntime();
    const isFilteredTransfer = command.isFilteredTransfer;
    const isQuantityTransfer = command.isQuantityTransfer;
    const isQuantityReturn = command.isQuantityReturn;
    const isWholePlaceReturn = command.isWholePlaceReturn;
    const isRowReturn = command.isReturnProduct;
    const isRowTransfer = command.isContainerTransfer;

    const transfer = () => {
        if (isWholePlaceReturn) {
            return shipmentOrchestrator.returnTransportPlaceContents();
        }

        if (isQuantityReturn) {
            return shipmentOrchestrator.requestReturnQuantity();
        }

        if (isRowReturn) {
            return shipmentOrchestrator.returnDestinationProductRow();
        }

        if (isFilteredTransfer) {
            return shipmentOrchestrator.transferAllByFilter();
        }

        if (isQuantityTransfer) {
            return shipmentOrchestrator.requestTransferQuantity();
        }

        if (isRowTransfer) {
            return shipmentOrchestrator.transferSourceRow();
        }
    };

    const available =
        (isWholePlaceReturn && shipmentOrchestrator.canReturnTransportPlaceContents) ||
        (isQuantityReturn && shipmentOrchestrator.canReturnQuantity) ||
        (isRowReturn && shipmentOrchestrator.canReturnDestinationProductRow) ||
        (isFilteredTransfer && shipmentOrchestrator.canTransferAllByFilter) ||
        (isQuantityTransfer && shipmentOrchestrator.canTransferQuantity) ||
        (isRowTransfer && shipmentOrchestrator.canTransferSourceRow);

    useShortcut(
        isWholePlaceReturn ||
            isQuantityReturn ||
            isRowReturn ||
            isFilteredTransfer ||
            isRowTransfer ||
            isQuantityTransfer
            ? shortcut
            : '',
        transfer
    );

    return (
        <Button
            disabled={!available}
            onClick={() => {
                void transfer();
            }}
            variant="outline"
            className="grid h-auto min-h-[40px] grid-cols-[14px_minmax(0,1fr)_max-content] gap-2 px-2.5 py-1.5 text-left text-[11px] leading-normal whitespace-normal [&>[data-slot=kbd]]:col-start-3"
            shortcut={shortcut}
            title={title}
        >
            {command.isReturn ? <ArrowLeft aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
            <span>{label}</span>
        </Button>
    );
});
