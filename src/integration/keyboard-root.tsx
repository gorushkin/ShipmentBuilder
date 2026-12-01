import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { reaction } from 'mobx';

import { connectKeyboard } from '@/features/keyboard-input';

import { useApplication } from './environment';

type KeyboardRootProps = { children: ReactNode };

export const KeyboardRoot = (props: KeyboardRootProps) => {
    const { children } = props;
    const { owns, runtime, surface } = useApplication();
    const { keyboard, shipmentOrchestrator } = runtime;

    useEffect(() => {
        const disconnect = connectKeyboard(keyboard, window, {
            mainReceiver: () => surface.querySelector<HTMLInputElement>('[data-main-command-input]'),
            owns,
        });
        const stop = reaction(
            () => shipmentOrchestrator.isProcessing,
            () => keyboard.reset()
        );

        return () => {
            stop();
            disconnect();
        };
    }, [keyboard, owns, shipmentOrchestrator, surface]);

    return children;
};
