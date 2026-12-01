import { describe, expect, it } from 'vitest';

import { getActionPanelStatus } from './action-panel-status';

const base = {
    activeTransportPlaceId: 'TP-1',
    feedback: { kind: 'info' as const, message: 'Выбор обновлён' },
    hasRemainingItems: true,
    hasSnapshot: true,
};

describe('getActionPanelStatus', () => {
    it('shows the initial scan prompt', () => {
        expect(getActionPanelStatus({ ...base, state: 'AwaitingScan' })).toMatchObject({
            message: 'Отсканируйте контейнер или товар',
        });
    });

    it('shows selected source states after transport place is selected', () => {
        expect(getActionPanelStatus({ ...base, state: 'ContainerSelected' })).toMatchObject({
            message: 'Контейнер выбран',
        });
        expect(getActionPanelStatus({ ...base, state: 'ProductSelected' })).toMatchObject({
            message: 'Товар выбран',
        });
    });

    it('requires a transport place before showing a stable source selection', () => {
        expect(
            getActionPanelStatus({
                ...base,
                activeTransportPlaceId: null,
                state: 'ContainerSelected',
            })
        ).toMatchObject({ message: 'Выберите транспортное место' });
    });

    it('describes pending input', () => {
        expect(
            getActionPanelStatus({
                ...base,
                state: 'QuantityInput',
            })
        ).toMatchObject({ message: 'Введите количество' });
        expect(getActionPanelStatus({ ...base, state: 'ReturnQuantityInput' })).toMatchObject({
            message: 'Введите количество возврата',
        });
    });

    it('prioritizes processing, errors, and completion in that order', () => {
        expect(
            getActionPanelStatus({
                ...base,
                feedback: { kind: 'error', message: 'Ошибка операции' },
                hasRemainingItems: false,
                state: 'QuantityMoving',
            })
        ).toMatchObject({ message: 'Обработка…' });
        expect(
            getActionPanelStatus({
                ...base,
                feedback: { kind: 'error', message: 'Ошибка операции' },
                hasRemainingItems: false,
                state: 'AwaitingScan',
            })
        ).toMatchObject({ message: 'Ошибка операции' });
        expect(getActionPanelStatus({ ...base, hasRemainingItems: false, state: 'AwaitingScan' })).toMatchObject({
            message: 'Все товары распределены',
        });
    });
});
