import { describe, expect, it, vi } from 'vitest';

import { KeyboardManager, normalizeShortcut } from './keyboard-manager';

describe('completed command routing', () => {
    it('reserves letters case insensitively, preserves entity text and routes CMD separately', () => {
        const manager = new KeyboardManager();
        const create = vi.fn();
        const scan = vi.fn();
        manager.register({ handler: create, shortcut: 'N' });
        manager.onSequence(scan);
        manager.submit(' n ');
        manager.submit('N00001');
        manager.submit(' CMD:ALL ');
        manager.submit('unknown');
        expect(create).toHaveBeenCalledOnce();
        expect(scan.mock.calls).toEqual([['N00001'], ['CMD:ALL'], ['unknown']]);
    });

    it('checks current availability and never turns a known disabled action into an entity', () => {
        let enabled = false;
        const manager = new KeyboardManager({ isAction: (value) => value.toLowerCase() === 'b' });
        const action = vi.fn();
        const scan = vi.fn();
        manager.register({ accepts: () => enabled, handler: action, shortcut: 'n' });
        manager.onSequence(scan);
        manager.submit('n');
        manager.submit('b');
        expect(action).not.toHaveBeenCalled();
        expect(scan).not.toHaveBeenCalled();
        enabled = true;
        manager.submit('n');
        expect(action).toHaveBeenCalledOnce();
    });

    it('does not queue busy input but keeps F2/F3 available', () => {
        let busy = true;
        const manager = new KeyboardManager({ canSubmit: () => !busy });
        const scan = vi.fn();
        const service = vi.fn();
        manager.onSequence(scan);
        manager.register({ handler: service, shortcut: 'F3' });
        manager.submit('O00001');
        manager.service('F3', { editing: true });
        busy = false;
        expect(scan).not.toHaveBeenCalled();
        expect(service).toHaveBeenCalledOnce();
        manager.submit('O00001');
        expect(scan).toHaveBeenCalledOnce();
    });

    it('isolates nested modal/list contexts and resumes their parent in order', () => {
        const manager = new KeyboardManager();
        const background = vi.fn();
        const modal = vi.fn();
        manager.onSequence(background);
        manager.register({ handler: background, shortcut: 'F2' });
        const release = manager.suspend({ kind: 'dialog', receive: modal });
        manager.submit('CMD:CANCEL');
        expect(manager.service('F2', { editing: false })).toBe(false);
        const list = manager.suspend();
        manager.submit('N');
        expect(modal).toHaveBeenCalledExactlyOnceWith('CMD:CANCEL');
        list();
        list();
        manager.submit('e');
        expect(modal).toHaveBeenLastCalledWith('e');
        release();
        manager.submit('O00001');
        expect(background).toHaveBeenCalledExactlyOnceWith('O00001');
    });

    it('unregisters only its own handler, rejects conflicts and disconnects sequences', () => {
        const manager = new KeyboardManager();
        const handler = vi.fn();
        const remove = manager.register({ handler, shortcut: 'n' });
        expect(() => manager.register({ handler, shortcut: 'N' })).toThrow();
        remove();
        manager.register({ handler, shortcut: 'n' });
        remove();
        manager.submit('N');
        expect(handler).toHaveBeenCalledOnce();
        const removeSequence = manager.onSequence(handler);
        expect(() => manager.onSequence(handler)).toThrow();
        removeSequence();
        manager.submit('unhandled');
        expect(handler).toHaveBeenCalledOnce();
    });

    it('reports sync and async failures and leaves the next action usable', async () => {
        const onError = vi.fn();
        const manager = new KeyboardManager({ onError });
        manager.register({
            handler: () => {
                throw new Error('sync');
            },
            shortcut: 'n',
        });
        manager.register({ handler: () => Promise.reject(new Error('async')), shortcut: 'p' });
        manager.submit('n');
        manager.submit('p');
        await Promise.resolve();
        expect(onError).toHaveBeenCalledTimes(2);
    });

    it('disposes input and service handlers idempotently', () => {
        const manager = new KeyboardManager();
        const handler = vi.fn();
        manager.register({ handler, shortcut: 'F3' });
        manager.onSequence(handler);
        manager.dispose();
        manager.dispose();
        manager.submit('O00001');
        manager.service('F3', { editing: true });
        expect(handler).not.toHaveBeenCalled();
    });

    it.each(['ctrl+n', 'Shift+D', 'Escape', 'F4', 'nn', ''])('rejects invalid token %s', (value) => {
        expect(() => normalizeShortcut(value)).toThrow();
    });
});
