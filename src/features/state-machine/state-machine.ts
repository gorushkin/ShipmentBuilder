import { actionBound, computed, makeObservable, observableRef } from 'mobx';

export type StateGraph<S extends string> = Readonly<Record<S, readonly S[]>>;
export type StateValidators<S extends string> = Partial<Record<S, () => void>>;

/** Validates explicit transitions; application data never enters the machine. */
export class StateMachine<S extends string> {
    private readonly graph: StateGraph<S>;
    private readonly validators: StateValidators<S>;
    private current: S;
    private saved: S | undefined;

    constructor(initial: S, graph: StateGraph<S>, validators: StateValidators<S> = {}) {
        this.graph = graph;
        this.validators = validators;
        this.current = initial;

        makeObservable<this, 'current'>(this, {
            current: observableRef,
            discardSaved: actionBound,
            restore: actionBound,
            save: actionBound,
            state: computed,
            transition: actionBound,
        });
    }

    get state(): S {
        return this.current;
    }

    canTransition(target: S): boolean {
        return target !== this.current && this.graph[this.current].includes(target);
    }

    transition(target: S): void {
        if (target === this.current) {
            return;
        }

        if (!this.canTransition(target)) {
            throw new Error(`Forbidden transition: ${this.current} -> ${target}`);
        }

        this.validators[target]?.();
        this.current = target;
        console.info('[StateMachine] Current state:', this.current);
    }

    save(expected: S = this.current): void {
        if (expected !== this.current) {
            throw new Error(`Cannot save step: expected ${expected}, current ${this.current}`);
        }

        if (this.saved !== undefined) {
            throw new Error('A saved step already exists');
        }

        this.saved = this.current;
    }

    restore(): void {
        if (this.saved === undefined) {
            throw new Error('No saved step');
        }

        this.transition(this.saved);
        this.saved = undefined;
    }

    discardSaved(): void {
        this.saved = undefined;
    }
}
