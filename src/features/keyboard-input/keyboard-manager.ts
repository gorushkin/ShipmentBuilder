export type KeyboardContext = {
    editing: boolean;
    targetId?: string;
};

export type ShortcutRegistration = {
    accepts?: (context: KeyboardContext) => boolean;
    handler: () => void | Promise<void>;
    shortcut: string;
};

export type InputScope = {
    kind: 'dialog' | 'list';
    receive?: (value: string) => void | Promise<void>;
    receiver?: () => HTMLInputElement | null;
};

type KeyboardManagerOptions = {
    canSubmit?: () => boolean;
    isAction?: (value: string) => boolean;
    onError?: (error: unknown) => void | Promise<void>;
};

export const normalizeShortcut = (shortcut: string): string => {
    const value = shortcut.trim().toLowerCase();

    if (!/^(?:[a-z]|f[23])$/.test(value)) {
        throw new Error(`Некорректная команда: ${shortcut}`);
    }

    return value;
};

/** Routes completed values; DOM input and focus belong to connectKeyboard. */
export class KeyboardManager {
    private readonly registrations = new Map<string, ShortcutRegistration>();
    private readonly scopes = new Map<symbol, InputScope>();
    private readonly listeners = new Set<() => void>();
    private sequenceHandler: ((value: string) => void | Promise<void>) | null = null;
    private disposed = false;

    private readonly options: KeyboardManagerOptions;

    constructor(options: KeyboardManagerOptions = {}) {
        this.options = options;
    }

    get isSuspended(): boolean {
        return this.scopes.size > 0;
    }

    get scope(): InputScope | undefined {
        return [...this.scopes.values()].at(-1);
    }

    register(registration: ShortcutRegistration): () => void {
        const token = normalizeShortcut(registration.shortcut);

        if (this.registrations.has(token)) {
            throw new Error(`Команда уже зарегистрирована: ${token}`);
        }

        this.registrations.set(token, registration);

        return () => {
            if (this.registrations.get(token) === registration) {
                this.registrations.delete(token);
            }
        };
    }

    onSequence(handler: (value: string) => void | Promise<void>): () => void {
        if (this.sequenceHandler) {
            throw new Error('Получатель строк уже зарегистрирован');
        }

        this.sequenceHandler = handler;

        return () => {
            if (this.sequenceHandler === handler) {
                this.sequenceHandler = null;
                this.reset();
            }
        };
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    suspend(scope: InputScope = { kind: 'list' }): () => void {
        const id = Symbol();
        this.scopes.set(id, scope);
        this.reset();

        return () => {
            if (this.scopes.delete(id)) {
                this.reset();
            }
        };
    }

    submit(value: string): void {
        const text = value.trim();

        if (this.disposed || !text || this.options.canSubmit?.() === false) {
            return;
        }

        console.info('[keyboard-input] submit:', JSON.stringify(value));

        const scope = this.scope;

        if (scope) {
            if (scope.kind === 'dialog' && scope.receive) {
                this.invoke(() => scope.receive?.(text));
            }

            return;
        }

        const registration = /^[a-z]$/i.test(text) ? this.registrations.get(text.toLowerCase()) : undefined;

        if (registration) {
            if (registration.accepts?.({ editing: false }) !== false) {
                this.invoke(registration.handler);
            }

            return;
        }

        if (this.options.isAction?.(text)) {
            return;
        }

        if (this.sequenceHandler) {
            this.invoke(() => this.sequenceHandler?.(text));
        }
    }

    service(key: string, context: KeyboardContext, repeat = false): boolean {
        if (this.disposed || this.isSuspended || !/^f[23]$/i.test(key)) {
            return false;
        }

        const registration = this.registrations.get(key.toLowerCase());

        if (!registration || registration.accepts?.(context) === false) {
            return false;
        }

        if (!repeat) {
            this.invoke(registration.handler);
        }

        return true;
    }

    reset(): void {
        this.listeners.forEach((listener) => listener());
    }

    dispose(): void {
        this.disposed = true;
        this.reset();
        this.registrations.clear();
        this.scopes.clear();
        this.sequenceHandler = null;
        this.listeners.clear();
    }

    private invoke(handler: () => void | Promise<void>): void {
        try {
            const result = handler();

            if (result) {
                void result.catch((error: unknown) => this.reportError(error));
            }
        } catch (error) {
            this.reportError(error);
        }
    }

    private reportError(error: unknown): void {
        try {
            const result = this.options.onError?.(error);

            if (result) {
                void result.catch((failure: unknown) => console.error(failure));
            }
        } catch (failure) {
            console.error(failure);
        }
    }
}
