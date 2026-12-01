import { parse } from 'yaml';

import { config } from '@/config';
import { normalizeShortcut } from '@/features/keyboard-input/keyboard-manager';

import { defaultCommands } from './defaults';

type Command = { description: string; label: string; shortcut: string };
export type CommandId = keyof typeof defaultCommands;
export type Commands = Record<CommandId, Command>;

export let commands: Commands = structuredClone(defaultCommands);

const isRecord = (value: unknown): value is Record<string, unknown> => {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
};

export const parseCommands = (source: string): Commands => {
    const document: unknown = parse(source);

    if (!isRecord(document) || !isRecord(document.commands)) {
        throw new Error('Ожидается объект commands');
    }

    const result: Commands = structuredClone(defaultCommands);

    for (const [id, value] of Object.entries(document.commands)) {
        if (!Object.hasOwn(result, id)) {
            throw new Error(`Неизвестная команда: ${id}`);
        }

        if (!isRecord(value)) {
            throw new Error(`Некорректная команда: ${id}`);
        }

        const command = result[id as CommandId];

        for (const field of Object.keys(value)) {
            if (!['label', 'description', 'shortcut'].includes(field)) {
                throw new Error(`Неизвестное поле ${id}.${field}`);
            }
        }

        for (const field of ['label', 'description'] as const) {
            if (value[field] === undefined) {
                continue;
            }
            if (typeof value[field] !== 'string' || !value[field].trim()) {
                throw new Error(`Ожидается непустая строка ${id}.${field}`);
            }

            command[field] = value[field];
        }

        if (value.shortcut !== undefined) {
            if (value.shortcut === null) {
                command.shortcut = '';
            } else if (typeof value.shortcut === 'string' && value.shortcut.trim()) {
                command.shortcut = normalizeShortcut(value.shortcut);
            } else {
                throw new Error(`Некорректное сочетание ${id}.shortcut`);
            }
        }
    }

    const assigned = new Map<string, string>();

    for (const [id, command] of Object.entries(result)) {
        if (!command.shortcut) {
            continue;
        }

        const shortcut = normalizeShortcut(command.shortcut);
        const service = { barcodeToggle: 'f2', historyToggle: 'f3' };
        const expected = service[id as keyof typeof service];

        if ((expected && shortcut !== expected) || (!expected && !/^[a-z]$/.test(shortcut))) {
            throw new Error(`Некорректное назначение ${id}.shortcut`);
        }

        const other = assigned.get(shortcut);

        if (other) {
            throw new Error(`Конфликт сочетания ${shortcut}: ${other}, ${id}`);
        }

        assigned.set(shortcut, id);
    }

    return result;
};

export const loadCommands = async (
    url = `${config.baseUrl}commands.yaml`,
    reset = false,
    signal?: AbortSignal
): Promise<void> => {
    if (reset) {
        commands = structuredClone(defaultCommands);
    }
    try {
        const response = await fetch(url, {
            cache: 'no-store',
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const parsed = parseCommands(await response.text());
        if (!signal?.aborted) {
            commands = parsed;
        }
    } catch (error) {
        if (signal?.aborted) {
            return;
        }
        console.error('Не удалось загрузить commands.yaml; используются встроенные настройки.', error);
    }
};
