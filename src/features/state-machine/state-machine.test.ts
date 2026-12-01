import { isAction, isObservable, reaction, runInAction } from 'mobx';
import { describe, expect, it, vi } from 'vitest';

import { executionStates, shipmentGraph, type ShipmentState } from './legacy/shipment-graph';
import { StateMachine } from './state-machine';

const graph = { a: ['b'], b: ['a', 'c'], c: [] } as const;

describe('StateMachine', () => {
    it('checks the graph before validators and leaves state unchanged on failure/no-op', () => {
        const validate = vi.fn(() => {
            throw new Error('validation');
        });
        const machine = new StateMachine<'a' | 'b' | 'c'>('a', graph, { b: validate, c: validate });
        const changed = vi.fn();
        const dispose = reaction(() => machine.state, changed);
        expect(machine.canTransition('b')).toBe(true);
        expect(validate).not.toHaveBeenCalled();
        expect(machine.canTransition('a')).toBe(false);
        machine.transition('a');
        expect(() => machine.transition('c')).toThrow('Forbidden');
        expect(validate).not.toHaveBeenCalled();
        expect(() => machine.transition('b')).toThrow('validation');
        expect(validate).toHaveBeenCalledTimes(1);
        expect(machine.state).toBe('a');
        expect(changed).not.toHaveBeenCalled();
        dispose();
    });

    it('uses MobX actions and publishes only the final state of an enclosing action', () => {
        const machine = new StateMachine<'a' | 'b' | 'c'>('a', graph);
        const changed = vi.fn();
        const dispose = reaction(() => machine.state, changed);
        // eslint-disable-next-line @typescript-eslint/unbound-method -- MobX actionBound binds these methods; inspect their action annotations.
        for (const method of [machine.transition, machine.save, machine.restore, machine.discardSaved])
            expect(isAction(method)).toBe(true);
        expect(isObservable(graph)).toBe(false);
        expect(Object.getOwnPropertyDescriptor(StateMachine.prototype, 'state')).toMatchObject({
            set: undefined,
        });
        runInAction(() => {
            machine.transition('b');
            machine.transition('c');
        });
        expect(changed).toHaveBeenCalledTimes(1);
        expect(changed.mock.calls[0][0]).toBe('c');
        dispose();
    });

    it('keeps one checkpoint, restores once and silently discards', () => {
        const machine = new StateMachine<'a' | 'b' | 'c'>('a', graph);
        const changed = vi.fn();
        const dispose = reaction(() => machine.state, changed);
        expect(() => machine.restore()).toThrow('No saved');
        machine.save();
        expect(() => machine.save()).toThrow('already');
        expect(changed).not.toHaveBeenCalled();
        machine.transition('b');
        machine.restore();
        expect(machine.state).toBe('a');
        expect(() => machine.restore()).toThrow('No saved');
        changed.mockClear();
        machine.save();
        machine.discardSaved();
        machine.discardSaved();
        expect(changed).not.toHaveBeenCalled();
        dispose();
    });

    it('preserves the checkpoint on forbidden restore and validator failure', () => {
        let fail = true;
        const machine = new StateMachine<'a' | 'b' | 'c'>('a', graph, {
            a: () => {
                if (fail) throw new Error('blocked');
            },
        });
        machine.save();
        machine.transition('b');
        expect(() => machine.restore()).toThrow('blocked');
        expect(machine.state).toBe('b');
        expect(() => machine.save()).toThrow('already');
        fail = false;
        machine.restore();
        expect(machine.state).toBe('a');
        machine.save();
        machine.transition('b');
        machine.transition('c');
        expect(() => machine.restore()).toThrow('Forbidden');
        expect(() => machine.save()).toThrow('already');
    });
});

describe('S3 graph', () => {
    const states = Object.keys(shipmentGraph) as ShipmentState[];
    for (const from of states)
        for (const to of states) {
            it(`${from} -> ${to}`, () => {
                const machine = new StateMachine(from, shipmentGraph);
                const allowed = shipmentGraph[from].includes(to);
                expect(machine.canTransition(to)).toBe(allowed);
                if (from === to) {
                    machine.transition(to);
                    expect(machine.state).toBe(from);
                } else if (allowed) {
                    machine.transition(to);
                    expect(machine.state).toBe(to);
                } else {
                    expect(() => machine.transition(to)).toThrow('Forbidden');
                    expect(machine.state).toBe(from);
                }
            });
        }
    it('preserves container transfer context while other legacy execution states reset', () => {
        expect(executionStates).toHaveLength(9);
        for (const state of executionStates) {
            expect(shipmentGraph[state]).toEqual(
                state === 'ContainerFilterMoving' || state === 'ContainerProductMoving'
                    ? ['ContainerSelected', 'ProductRowSelected']
                    : state === 'SelectedProductMoving' || state === 'ProductFilterMoving'
                      ? ['AwaitingScan', 'ProductSelected', 'ProductRowSelected']
                      : state === 'QuantityMoving'
                        ? [
                              'QuantityInput',
                              'AwaitingScan',
                              'ContainerSelected',
                              'ProductSelected',
                              'ProductRowSelected',
                          ]
                        : state === 'TransportPlaceRowReturning'
                          ? ['AwaitingScan', 'ContainerSelected', 'ProductSelected', 'ProductRowSelected']
                          : ['AwaitingScan']
            );
        }
    });
});
