import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { api, ApiError } from '@/services/api';
import { SessionAuthError } from '@/services/session-auth';

export function ApiTestButton() {
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const [result, setResult] = useState('Проверка ещё не запускалась.');
    const running = useRef(false);

    async function run(path: 'Test' | 'users' | 'extra/controlpost/settings') {
        if (running.current) return;
        running.current = true;
        setPending(true);
        setResult(`GET ${path}: выполняется запрос…`);
        try {
            const response = await api.get(
                path,
                path === 'extra/controlpost/settings' ? { query: { post: 'POST-01-01' } } : undefined
            );
            setResult(`GET ${path}\nHTTP ${response.status}\n${JSON.stringify(response.data, null, 2)}`);
        } catch (error) {
            setResult(
                error instanceof ApiError
                    ? error.message
                    : error instanceof SessionAuthError
                      ? `Авторизация недоступна: ${error.message}`
                      : 'Не удалось выполнить запрос. Проверьте соединение и доступность сервера.'
            );
        } finally {
            running.current = false;
            setPending(false);
        }
    }

    return (
        <>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                Проверить API
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Проверка API</DialogTitle>
                        <DialogDescription>
                            Ручные запросы к API. Test изменяет данные тестовой базы; users получает список
                            пользователей. Настройки поста запрашиваются для POST-01-01.
                        </DialogDescription>
                    </DialogHeader>
                    <pre
                        role="status"
                        aria-live="polite"
                        aria-atomic="true"
                        className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm"
                    >
                        {result}
                    </pre>
                    <DialogFooter className="flex-wrap">
                        <DialogClose render={<Button variant="outline" />}>Закрыть</DialogClose>
                        <Button disabled={pending} onClick={() => void run('extra/controlpost/settings')}>
                            Настройки поста POST-01-01
                        </Button>
                        <Button disabled={pending} onClick={() => void run('users')}>
                            Получить пользователей
                        </Button>
                        <Button disabled={pending} onClick={() => void run('Test')}>
                            {pending ? 'Выполняется…' : 'Выполнить Test'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
