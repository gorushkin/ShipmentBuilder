import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
// import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite';

import { getServerConfig } from './config.ts';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
    const { apiProxy } = getServerConfig(mode);
    return {
        // plugins: [react()],
        plugins: [react(), tailwindcss()],
        resolve: {
            alias: {
                '@': path.resolve(import.meta.dirname, './src'),
            },
        },
        // resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
        server: {
            proxy: apiProxy ? { '/ILSIntegrationServices': apiProxy } : undefined,
        },
    };
});
