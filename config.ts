import { loadEnv } from 'vite';

// Node-only configuration. Never import this file from src/.
export function getServerConfig(mode: string) {
    const env = mode === 'development' ? loadEnv(mode, import.meta.dirname, 'DEV_API_PROXY_') : {};
    const target = env.DEV_API_PROXY_TARGET?.trim();
    if (!target) return { apiProxy: undefined };
    let valid = false;
    try {
        const url = new URL(target);
        valid =
            ['http:', 'https:'].includes(url.protocol) &&
            Boolean(url.hostname) &&
            url.pathname === '/' &&
            !url.search &&
            !url.hash &&
            !url.username &&
            !url.password;
    } catch {
        /* Report the variable name, never its contents. */
    }
    if (!valid) throw new Error('DEV_API_PROXY_TARGET must be an absolute HTTP(S) server origin');
    return {
        apiProxy: { changeOrigin: true, secure: env.DEV_API_PROXY_INSECURE !== 'true', target },
    };
}
