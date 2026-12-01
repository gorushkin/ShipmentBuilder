import { Plus } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Button } from '@/components/ui/button';
import { commands } from '@/features/command-config';
import { useShortcut } from '@/features/keyboard-input';
import { useRuntime } from '@/integration/environment';
import { shipmentShortcuts } from '@/pages/shipment/shared/shortcuts';

export const CreateTransportPlaceAction = observer(() => {
    const { shipmentOrchestrator } = useRuntime();

    useShortcut(shipmentShortcuts.createTransportPlace, () => shipmentOrchestrator.createTransportPlace());

    return (
        <Button
            disabled={!shipmentOrchestrator.canCreateTransportPlace}
            onClick={() => {
                void shipmentOrchestrator.createTransportPlace();
            }}
            shortcut={shipmentShortcuts.createTransportPlace}
            title={commands.createTransportPlace.description}
            size="sm"
        >
            <Plus aria-hidden="true" />
            {commands.createTransportPlace.label}
        </Button>
    );
});
