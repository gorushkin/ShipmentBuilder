import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { expect, it, vi } from 'vitest';

import { ShipmentCommand } from '@/features/shipment-orchestrator/command-input';

import { TransferAction } from './transfer-action';

const { button, runtime, shortcut } = vi.hoisted(() => ({
    button: vi.fn<(props: { disabled: boolean; onClick: () => void }) => null>(() => null),
    runtime: {
        shipmentOrchestrator: {
            canTransferAllByFilter: true,
            canTransferQuantity: true,
            canTransferSourceRow: true,
            requestTransferQuantity: vi.fn(),
            transferAllByFilter: vi.fn(),
            transferSourceRow: vi.fn(),
        },
    },
    shortcut: vi.fn<(key: string, callback: () => void) => void>(),
}));

vi.mock('@/components/ui/button', () => ({ Button: button }));
vi.mock('@/features/keyboard-input', () => ({ useShortcut: shortcut }));
vi.mock('@/integration/environment', () => ({ useRuntime: () => runtime }));

it.each([
    ShipmentCommand.transferContainer(),
    ShipmentCommand.transferFiltered(),
    ShipmentCommand.requestTransferQuantity(),
])('routes %s button and shortcut through the same operation and reflects availability', (command) => {
    const render = () =>
        renderToStaticMarkup(
            createElement(TransferAction, { command, label: 'Перенести', shortcut: 'd', title: 'Перенести' })
        );
    render();
    expect(button.mock.lastCall?.[0].disabled).toBe(false);
    button.mock.lastCall?.[0].onClick();
    shortcut.mock.lastCall?.[1]();
    const workflow = runtime.shipmentOrchestrator;
    let operation = workflow.transferAllByFilter;
    if (command.isQuantityTransfer) {
        operation = workflow.requestTransferQuantity;
    }
    if (command.isContainerTransfer) {
        operation = workflow.transferSourceRow;
    }
    expect(operation).toHaveBeenCalledTimes(2);
    workflow.canTransferQuantity = false;
    workflow.canTransferSourceRow = false;
    workflow.canTransferAllByFilter = false;
    render();
    expect(button.mock.lastCall?.[0].disabled).toBe(true);
    workflow.canTransferQuantity = true;
    workflow.canTransferSourceRow = true;
    workflow.canTransferAllByFilter = true;
});
