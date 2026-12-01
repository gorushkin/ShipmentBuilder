import type { KeyboardManager } from './keyboard-manager';
import type { KeyboardContext } from './keyboard-manager';

export const keyboardContext = (target: EventTarget | null): KeyboardContext => {
    const element = target instanceof Element ? target : null;
    const editing =
        Boolean(element?.closest('input, textarea, select')) ||
        (element instanceof HTMLElement && element.isContentEditable);

    return { editing, targetId: element?.id };
};

const connections = new WeakMap<Window, () => void>();

type KeyboardConnection = {
    mainReceiver: () => HTMLInputElement | null;
    owns: (node: Node | null) => boolean;
};

/** A single connection owns focus and DOM routing for the application's surface and portals. */
export const connectKeyboard = (
    manager: KeyboardManager,
    window: Window,
    options: KeyboardConnection
): (() => void) => {
    if (connections.has(window)) {
        throw new Error('Глобальная клавиатура уже подключена');
    }

    const { document } = window;
    const { mainReceiver, owns } = options;
    let connected = true;
    let composing = false;
    let lastField: HTMLInputElement | null = null;
    let previousScope = manager.scope;
    let pointerTarget: Node | null = null;

    const receiver = () => {
        if (manager.scope) {
            return manager.scope.receiver?.() ?? null;
        }

        return mainReceiver();
    };

    const clear = () => {
        if (lastField) {
            lastField.value = '';
        }

        const current = receiver();

        if (current) {
            current.value = '';
        }
    };

    const restore = () => {
        const active = document.activeElement;

        if (!connected || (active !== document.body && !owns(active))) {
            return;
        }

        const field = receiver();

        if (field?.isConnected && !keyboardContext(active).editing) {
            field.focus({ preventScroll: true });
        }
    };

    const unsubscribe = manager.subscribe(() => {
        clear();
        const scope = manager.scope;
        const closing = previousScope && previousScope !== scope;
        previousScope = scope;

        if (closing) {
            // One deferred handoff lets the popup's own focus restoration finish first.
            window.requestAnimationFrame(restore);
        }
    });

    const consume = (event: KeyboardEvent) => {
        event.preventDefault();
        event.stopImmediatePropagation();
    };

    const down = (event: KeyboardEvent) => {
        if (!owns(document.activeElement) || composing || event.isComposing || event.keyCode === 229) {
            return;
        }

        if (event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }

        if (/^F[23]$/.test(event.key) && !event.shiftKey) {
            if (manager.service(event.key, keyboardContext(document.activeElement), event.repeat)) {
                consume(event);
            }

            return;
        }

        const field = receiver();

        if (!field?.isConnected) {
            return;
        }

        const active = document.activeElement;

        if (active !== field) {
            if (keyboardContext(active).editing || event.key.length !== 1 || event.key === ' ') {
                return;
            }

            // Preserve the first character when a scan starts on a button, without stealing editing/navigation.
            field.focus({ preventScroll: true });
            if (!field.readOnly) {
                field.value = event.key;
            }
            consume(event);

            return;
        }

        if (event.key === 'Escape') {
            field.value = '';

            if (!manager.scope) {
                consume(event);
            }

            return;
        }

        if (event.key !== 'Enter' && event.key !== 'Tab') {
            return;
        }

        if (event.key === 'Tab' && (!field.value || event.shiftKey)) {
            return;
        }

        consume(event);

        if (event.repeat) {
            return;
        }

        const value = field.value;
        field.value = '';
        manager.submit(value);
    };

    const focus = () => {
        const current = receiver();

        if (lastField && document.activeElement !== lastField) {
            lastField.value = '';
        }

        lastField = document.activeElement === current ? current : null;
    };

    const pointerDown = (event: PointerEvent) => {
        pointerTarget = event.target instanceof Node ? event.target : null;
    };

    const click = (event: MouseEvent) => {
        const target = pointerTarget;
        pointerTarget = null;

        if (!target || !owns(target) || event.detail === 0 || keyboardContext(target).editing) {
            return;
        }

        const scope = manager.scope;

        queueMicrotask(() => {
            if (manager.scope === scope) {
                restore();
            }
        });
    };

    const compositionStart = () => {
        composing = true;
    };
    const compositionEnd = () => {
        composing = false;
    };
    const blur = () => {
        composing = false;
        clear();
    };

    window.addEventListener('keydown', down, true);
    window.addEventListener('focusin', focus, true);
    window.addEventListener('pointerdown', pointerDown, true);
    window.addEventListener('click', click, true);
    window.addEventListener('compositionstart', compositionStart, true);
    window.addEventListener('compositionend', compositionEnd, true);
    window.addEventListener('blur', blur);
    mainReceiver()?.focus({ preventScroll: true });

    const disconnect = () => {
        if (!connected) {
            return;
        }

        connected = false;
        clear();
        unsubscribe();
        window.removeEventListener('keydown', down, true);
        window.removeEventListener('focusin', focus, true);
        window.removeEventListener('pointerdown', pointerDown, true);
        window.removeEventListener('click', click, true);
        window.removeEventListener('compositionstart', compositionStart, true);
        window.removeEventListener('compositionend', compositionEnd, true);
        window.removeEventListener('blur', blur);
        connections.delete(window);
    };
    connections.set(window, disconnect);

    return disconnect;
};
