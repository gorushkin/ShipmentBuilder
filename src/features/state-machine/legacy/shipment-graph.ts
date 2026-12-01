import type { StateGraph } from '@/features/state-machine/state-machine';

export const executionStates = [
    'ContainerMoving',
    'ContainerProductMoving',
    'SelectedProductMoving',
    'QuantityMoving',
    'ContainerFilterMoving',
    'ProductFilterMoving',
    'TransportPlaceRowReturning',
    'TransportPlaceQuantityReturning',
    'TransportPlaceFilterReturning',
] as const;

export const workingStates = ['AwaitingScan', 'ContainerSelected', 'ProductSelected', 'ProductRowSelected'] as const;

export type ShipmentState =
    | (typeof executionStates)[number]
    | (typeof workingStates)[number]
    | 'WaitingForOrder'
    | 'OrderLoading'
    | 'QuantityInput'
    | 'ReturnQuantityInput';

const returns = ['TransportPlaceRowReturning', 'ReturnQuantityInput', 'TransportPlaceFilterReturning'] as const;

export const shipmentGraph: StateGraph<ShipmentState> = {
    AwaitingScan: ['OrderLoading', 'ContainerSelected', 'ProductSelected', ...returns],
    ContainerFilterMoving: ['ContainerSelected', 'ProductRowSelected'],
    ContainerMoving: ['AwaitingScan'],
    ContainerProductMoving: ['ContainerSelected', 'ProductRowSelected'],
    ContainerSelected: [
        'AwaitingScan',
        'OrderLoading',
        'ProductSelected',
        'ProductRowSelected',
        'ContainerMoving',
        'ContainerProductMoving',
        'ContainerFilterMoving',
        ...returns,
    ],
    OrderLoading: ['AwaitingScan', 'WaitingForOrder'],
    ProductFilterMoving: ['AwaitingScan', 'ProductSelected', 'ProductRowSelected'],
    ProductRowSelected: [
        'AwaitingScan',
        'OrderLoading',
        'ContainerSelected',
        'ProductSelected',
        'QuantityInput',
        'SelectedProductMoving',
        'ProductFilterMoving',
        'ContainerProductMoving',
        'ContainerFilterMoving',
        ...returns,
    ],
    ProductSelected: [
        'AwaitingScan',
        'ContainerSelected',
        'ProductRowSelected',
        'SelectedProductMoving',
        'ProductFilterMoving',
        ...returns,
    ],
    QuantityInput: ['ProductRowSelected', 'QuantityMoving'],
    QuantityMoving: ['QuantityInput', ...workingStates],
    ReturnQuantityInput: ['TransportPlaceQuantityReturning', ...workingStates],
    SelectedProductMoving: ['AwaitingScan', 'ProductSelected', 'ProductRowSelected'],
    TransportPlaceFilterReturning: ['AwaitingScan'],
    TransportPlaceQuantityReturning: ['AwaitingScan'],
    TransportPlaceRowReturning: [...workingStates],
    WaitingForOrder: ['OrderLoading'],
};
