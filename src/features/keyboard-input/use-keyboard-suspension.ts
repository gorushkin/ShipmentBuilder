import { useCallback, useLayoutEffect, useRef } from 'react';

import { useRuntime } from '@/integration/environment';

import type { InputScope } from './keyboard-manager';

export const useKeyboardSuspension = (open?: boolean, scope?: InputScope) => {
    const { keyboard } = useRuntime();
    const current = useRef(scope);
    const release = useRef<(() => void) | null>(null);

    useLayoutEffect(() => {
        current.current = scope;
    }, [scope]);

    const setSuspended = useCallback(
        (suspended: boolean) => {
            if (suspended && !release.current) {
                release.current = keyboard.suspend({
                    kind: current.current?.kind ?? 'list',
                    receive: (value) => current.current?.receive?.(value),
                    receiver: () => current.current?.receiver?.() ?? null,
                });
            }

            if (!suspended) {
                release.current?.();
                release.current = null;
            }
        },
        [keyboard]
    );

    useLayoutEffect(() => {
        if (open !== undefined) {
            setSuspended(open);
        }
    }, [open, setSuspended]);
    useLayoutEffect(() => () => setSuspended(false), [setSuspended]);

    return setSuspended;
};
