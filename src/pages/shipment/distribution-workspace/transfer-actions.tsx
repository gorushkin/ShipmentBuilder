import { commands } from '@/features/command-config';
import { ShipmentCommand } from '@/features/shipment-orchestrator/command-input';
import { shipmentShortcuts } from '@/pages/shipment/shared/shortcuts';
import { UnavailableButton } from '@/pages/shipment/shared/unavailable-control';

import { TransferAction } from './transfer-action';

export const TransferActions = () => {
    const transferActions = [
        [
            ShipmentCommand.transferContainer(),
            commands.transferRow.label,
            shipmentShortcuts.transferRow,
            commands.transferRow.description,
        ],
        [
            ShipmentCommand.transferFiltered(),
            commands.transferAll.label,
            shipmentShortcuts.transferAll,
            commands.transferAll.description,
        ],
        [
            ShipmentCommand.requestTransferQuantity(),
            commands.transferQuantity.label,
            shipmentShortcuts.transferQuantity,
            commands.transferQuantity.description,
        ],
    ] as const;

    const returnActions = [
        [
            ShipmentCommand.returnProduct(),
            commands.returnRow.label,
            shipmentShortcuts.returnRow,
            commands.returnRow.description,
        ],
        [
            ShipmentCommand.requestReturnQuantity(),
            commands.returnQuantity.label,
            shipmentShortcuts.returnQuantity,
            commands.returnQuantity.description,
        ],
        [
            ShipmentCommand.returnTransportPlace(),
            commands.returnAll.label,
            shipmentShortcuts.returnAll,
            commands.returnAll.description,
        ],
    ] as const;

    const renderAction = ([command, label, shortcut, title]: (typeof transferActions)[number]) => (
        <TransferAction key={command.id} command={command} label={label} shortcut={shortcut} title={title} />
    );

    return (
        <aside className="grid min-h-0 content-start gap-2 overflow-y-auto" aria-label="Распределение товаров">
            <div className="grid gap-3">
                <div className="grid gap-1.5" role="group" aria-label="Перенос в ТМ">
                    {transferActions.map(renderAction)}
                </div>
                <div className="grid gap-1.5" role="group" aria-label="PAL/MIX">
                    <UnavailableButton
                        className="w-full min-h-8 text-[11px]"
                        variant="outline"
                        shortcut={shipmentShortcuts.pal}
                        title={commands.pal.description}
                    >
                        {commands.pal.label}
                    </UnavailableButton>
                    <UnavailableButton
                        className="w-full min-h-8 text-[11px]"
                        variant="outline"
                        shortcut={shipmentShortcuts.mix}
                        title={commands.mix.description}
                    >
                        {commands.mix.label}
                    </UnavailableButton>
                </div>
                <div className="grid gap-1.5" role="group" aria-label="Возврат из ТМ">
                    {returnActions.map(renderAction)}
                </div>
            </div>
        </aside>
    );
};
