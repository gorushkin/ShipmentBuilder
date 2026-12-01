import type { AlertService } from '@/features/application-alerts';
import { commands } from '@/features/command-config';
import { KeyboardManager } from '@/features/keyboard-input/keyboard-manager';

import { createShipmentOrchestrator } from './index';

export function createShipmentRuntime(alerts: AlertService) {
    const shipmentOrchestrator = createShipmentOrchestrator(alerts);

    const keyboard = new KeyboardManager({
        canSubmit: () => !shipmentOrchestrator.isProcessing,
        isAction: (value) =>
            /^[a-z]$/i.test(value) &&
            Object.values(commands).some((command) => command.shortcut.toLowerCase() === value.toLowerCase()),
        onError: () =>
            alerts.publish({
                code: 'keyboard-handler-error',
                message: 'Не удалось выполнить действие клавиатуры',
                type: 'error',
            }),
    });

    return {
        dispose() {
            shipmentOrchestrator.dispose();
            keyboard.dispose();
        },
        keyboard,
        shipmentOrchestrator,
    };
}
