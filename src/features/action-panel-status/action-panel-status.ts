import type { ScanFeedback } from '@/features/scan-machine';
import type { ShipmentState } from '@/features/state-machine/legacy';
import { executionStates } from '@/features/state-machine/legacy';

export type ActionPanelStatus = {
    message: string;
    title: string;
    tone: 'error' | 'info' | 'processing' | 'success';
};

export type ActionPanelStatusInput = {
    activeTransportPlaceId: string | null;
    feedback: ScanFeedback;
    hasRemainingItems: boolean;
    hasSnapshot: boolean;
    state: ShipmentState;
};

export function getActionPanelStatus({
    activeTransportPlaceId,
    feedback,
    hasRemainingItems,
    hasSnapshot,
    state,
}: ActionPanelStatusInput): ActionPanelStatus {
    if (executionStates.some((step) => step === state) || state === 'OrderLoading') {
        return { message: 'Обработка…', title: 'Выполнение операции', tone: 'processing' };
    }

    if (feedback.kind === 'error') {
        return { message: feedback.message, title: 'Ошибка', tone: 'error' };
    }

    if (hasSnapshot && !hasRemainingItems) {
        return { message: 'Все товары распределены', title: 'Распределение завершено', tone: 'success' };
    }

    if (state === 'QuantityInput' || state === 'ReturnQuantityInput') {
        return {
            message: state === 'ReturnQuantityInput' ? 'Введите количество возврата' : 'Введите количество',
            title: 'Ввод количества',
            tone: 'info',
        };
    }

    if (!activeTransportPlaceId) {
        return { message: 'Выберите транспортное место', title: 'Выбор транспортного места', tone: 'info' };
    }

    if (state === 'ContainerSelected') {
        return { message: 'Контейнер выбран', title: 'Выбор контейнера', tone: 'success' };
    }

    if (state === 'ProductSelected' || state === 'ProductRowSelected') {
        return { message: 'Товар выбран', title: 'Выбор товара', tone: 'success' };
    }

    return { message: 'Отсканируйте контейнер или товар', title: 'Ожидание сканирования', tone: 'info' };
}
