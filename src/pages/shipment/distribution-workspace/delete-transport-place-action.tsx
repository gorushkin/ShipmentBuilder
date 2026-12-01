import { useRef } from 'react';

import { Trash2 } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { commands } from '@/features/command-config';
import { useShortcut } from '@/features/keyboard-input';
import { useApplication } from '@/integration/environment';
import { shipmentShortcuts } from '@/pages/shipment/shared/shortcuts';

export const DeleteTransportPlaceAction = observer(() => {
    const { runtime } = useApplication();
    const workflow = runtime.shipmentOrchestrator;
    const cancel = useRef<HTMLButtonElement>(null);
    const shortcut = shipmentShortcuts.deleteTransportPlace;
    const remove = () => {
        void workflow.requestDeleteTransportPlace();
    };
    useShortcut(shortcut, remove, { accepts: () => workflow.canDeleteTransportPlace });

    const confirmation = workflow.deleteConfirmation;
    const pending = workflow.state === 'DeletingTransportPlace';

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                disabled={!workflow.canDeleteTransportPlace}
                onClick={remove}
                shortcut={shortcut}
                title={commands.deleteTransportPlace.description}
            >
                <Trash2 aria-hidden="true" />
                {commands.deleteTransportPlace.label}
            </Button>
            {confirmation && (
                <Dialog
                    open
                    onOpenChange={(open, details) => {
                        if (!open && pending) {
                            details.cancel();
                            return;
                        }
                        if (!open) {
                            workflow.cancelDeleteTransportPlace();
                        }
                    }}
                >
                    <DialogContent initialFocus={cancel} showCloseButton={false} className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>Удалить {confirmation.number}?</DialogTitle>
                            <DialogDescription>
                                Все товары из {confirmation.number} будут возвращены в «К распределению», затем место
                                будет удалено.
                            </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                            <Button
                                ref={cancel}
                                variant="outline"
                                disabled={pending}
                                onClick={() => workflow.cancelDeleteTransportPlace()}
                            >
                                Отмена
                            </Button>
                            <Button
                                variant="destructive"
                                disabled={pending}
                                onClick={() => {
                                    void workflow.confirmDeleteTransportPlace();
                                }}
                            >
                                Вернуть товары и удалить
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
});
