import { useEffect, useEffectEvent } from 'react';

import { useRuntime } from '@/integration/environment';

import { normalizeShortcut } from './keyboard-manager';
import type { ShortcutRegistration } from './keyboard-manager';

type ShortcutOptions = Pick<ShortcutRegistration, 'accepts'>;

export const useShortcut = (
    shortcut: string,
    handler: ShortcutRegistration['handler'],
    options: ShortcutOptions = {}
): void => {
    const { keyboard } = useRuntime();
    const normalized = shortcut ? normalizeShortcut(shortcut) : null;
    const run = useEffectEvent(handler);
    const accepts = useEffectEvent<NonNullable<ShortcutOptions['accepts']>>(
        (context) => options.accepts?.(context) ?? true
    );

    useEffect(
        () =>
            normalized
                ? keyboard.register({
                      accepts: (context) => accepts(context),
                      handler: () => run(),
                      shortcut: normalized,
                  })
                : undefined,
        [keyboard, normalized]
    );
};
