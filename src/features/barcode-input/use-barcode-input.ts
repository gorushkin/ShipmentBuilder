import { useEffect, useEffectEvent, useState } from 'react';

import { barcodeShortcuts, useShortcut } from '@/features/keyboard-input';
import { useRuntime } from '@/integration/environment';

import { BarcodeInputController } from './barcode-input-controller';

export const useBarcodeInput = (onCompleted: (value: string) => void) => {
    const { keyboard, shipmentOrchestrator } = useRuntime();
    const [controller] = useState(() => new BarcodeInputController());
    const submit = useEffectEvent(onCompleted);

    useShortcut(barcodeShortcuts.toggle, () => controller.toggle());
    useShortcut(barcodeShortcuts.cancel, () => shipmentOrchestrator.cancelQuantity());

    useEffect(() => keyboard.onSequence((value) => submit(value)), [keyboard]);

    return controller;
};
