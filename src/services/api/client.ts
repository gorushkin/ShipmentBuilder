type Authorization = { getBaseUrl: () => string; getHeaders: () => Record<string, string> };
type GetOptions = {
    query?: Record<string, string | number | boolean>;
    signal?: AbortSignal;
};

export class ApiError extends Error {
    readonly status: number;

    constructor(status: number, message = `Ошибка API: HTTP ${status}`) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

export function createApiClient(auth: Authorization, transport: typeof fetch) {
    return {
        async get(path: string, options: GetOptions = {}): Promise<{ data: unknown; status: number }> {
            const base = new URL(auth.getBaseUrl());

            const url = new URL(path, base);

            if (
                !path ||
                /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(path) ||
                url.origin !== base.origin ||
                !url.pathname.startsWith(base.pathname) ||
                url.username ||
                url.password ||
                url.hash
            ) {
                throw new Error('Ожидается относительный путь внутри API сервиса');
            }

            for (const [key, value] of Object.entries(options.query ?? {})) {
                url.searchParams.set(key, String(value));
            }

            const response = await transport(url, {
                cache: 'no-store',
                headers: auth.getHeaders(),
                method: 'GET',
                redirect: 'error',
                signal: options.signal,
            });

            if (!response.ok) throw new ApiError(response.status);

            const text = await response.text();

            if (!text.trim()) return { data: null, status: response.status };

            try {
                const data: unknown = JSON.parse(text);
                return { data, status: response.status };
            } catch {
                throw new ApiError(response.status, `Некорректный JSON: HTTP ${response.status}`);
            }
        },
    };
}
