import { resolveCommand, type ShipmentCommand } from './command-input';

type ScannerInput = { command: ShipmentCommand; type: 'command' } | { barcode: string; type: 'entity-barcode' };

export const classifyScannerInput = (value: string): ScannerInput => {
    const command = resolveCommand(value);
    if (command) {
        return { command, type: 'command' };
    }

    return { barcode: value, type: 'entity-barcode' };
};
