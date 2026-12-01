import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { connectKeyboard } from './keyboard-dom';
import { KeyboardManager } from './keyboard-manager';

class TestWindow extends EventTarget {
    document: { activeElement: TestElement | null; body: TestElement | null } = { activeElement: null, body: null };
    requestAnimationFrame(callback: () => void) {
        callback();
        return 1;
    }
}

class TestElement extends EventTarget {
    id = '';
    value = '';
    isConnected = true;
    readOnly = false;
    editing = false;
    closest() {
        return this.editing ? this : null;
    }
    constructor(privateWindow: TestWindow) {
        super();
        this.window = privateWindow;
    }
    private window: TestWindow;
    focus() {
        this.window.document.activeElement = this;
        this.window.dispatchEvent(new Event('focusin'));
    }
}

const keyEvent = (key: string, extra = {}) => {
    const event = new Event('keydown', { cancelable: true });
    Object.assign(event, { key, ...extra });
    return event;
};

beforeEach(() => {
    vi.stubGlobal('Element', TestElement);
    vi.stubGlobal('HTMLElement', TestElement);
    vi.stubGlobal('Node', TestElement);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

const setup = () => {
    const window = new TestWindow();
    const input = new TestElement(window);
    input.editing = true;
    const manager = new KeyboardManager();
    const scan = vi.fn();
    const service = vi.fn();
    manager.onSequence(scan);
    manager.register({ handler: service, shortcut: 'F3' });
    let owned = true;
    const disconnect = connectKeyboard(manager, window as unknown as Window, {
        mainReceiver: () => input as unknown as HTMLInputElement,
        owns: () => owned,
    });

    return {
        disconnect,
        input,
        leave: () => {
            owned = false;
        },
        manager,
        scan,
        service,
        window,
    };
};

it('focuses once on connection and submits the current value only on a terminator without timers', () => {
    vi.useFakeTimers();
    const { disconnect, input, scan, window } = setup();
    expect(window.document.activeElement).toBe(input);
    input.value = 'N00001';
    vi.advanceTimersByTime(60000);
    expect(scan).not.toHaveBeenCalled();
    const tab = keyEvent('Tab');
    window.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(scan).toHaveBeenCalledExactlyOnceWith('N00001');
    expect(input.value).toBe('');
    input.value = 'O00001';
    window.dispatchEvent(keyEvent('Enter', { repeat: true }));
    expect(scan).toHaveBeenCalledTimes(1);
    window.dispatchEvent(keyEvent('Enter'));
    expect(scan).toHaveBeenLastCalledWith('O00001');
    disconnect();
});

it('preserves native editing in another field, with immediate F3 as an explicit exception', () => {
    const { disconnect, input, scan, service, window } = setup();
    const other = new TestElement(window);
    other.editing = true;
    input.value = 'partial';
    other.focus();
    other.value = '17';
    for (const key of ['n', 'Enter', 'Tab', 'Escape']) {
        const event = keyEvent(key);
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    }
    window.dispatchEvent(keyEvent('F3'));
    expect(service).toHaveBeenCalledOnce();
    expect(other.value).toBe('17');
    expect(window.document.activeElement).toBe(other);
    expect(input.value).toBe('');
    expect(scan).not.toHaveBeenCalled();
    disconnect();
});

it('respects IME, modifiers, empty Tab navigation, external ownership and disconnection', () => {
    const { disconnect, input, leave, scan, service, window } = setup();
    expect(() =>
        connectKeyboard(new KeyboardManager(), window as unknown as Window, {
            mainReceiver: () => null,
            owns: () => true,
        })
    ).toThrow();
    const emptyTab = keyEvent('Tab');
    window.dispatchEvent(emptyTab);
    expect(emptyTab.defaultPrevented).toBe(false);
    input.value = 'in progress';
    window.dispatchEvent(new Event('compositionstart'));
    window.dispatchEvent(keyEvent('Enter'));
    window.dispatchEvent(keyEvent('F3'));
    window.dispatchEvent(new Event('compositionend'));
    window.dispatchEvent(keyEvent('F3', { ctrlKey: true }));
    window.dispatchEvent(keyEvent('F3', { repeat: true }));
    expect(scan).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
    leave();
    window.dispatchEvent(keyEvent('F3'));
    expect(service).not.toHaveBeenCalled();
    disconnect();
    disconnect();
    window.dispatchEvent(keyEvent('Enter'));
    expect(scan).not.toHaveBeenCalled();
});

it('routes a first printable character from a button into a modal receiver and shields the background', () => {
    const { disconnect, manager, scan, service, window } = setup();
    const modalInput = new TestElement(window);
    modalInput.editing = true;
    const modal = vi.fn();
    const release = manager.suspend({
        kind: 'dialog',
        receive: modal,
        receiver: () => modalInput as unknown as HTMLInputElement,
    });
    const button = new TestElement(window);
    button.focus();
    window.dispatchEvent(keyEvent('C'));
    expect(modalInput.value).toBe('C');
    expect(window.document.activeElement).toBe(modalInput);
    modalInput.value = 'CMD:CANCEL';
    window.dispatchEvent(keyEvent('F3'));
    window.dispatchEvent(keyEvent('Tab'));
    expect(modal).toHaveBeenCalledExactlyOnceWith('CMD:CANCEL');
    expect(scan).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
    release();
    disconnect();
});
