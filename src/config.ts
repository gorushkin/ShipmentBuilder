export const config = {
    baseUrl: import.meta.env.BASE_URL,
    get developmentAuthorization() {
        return {
            environment: import.meta.env.VITE_DEV_ENVIRONMENT,
            token: import.meta.env.VITE_DEV_AUTH_TOKEN,
            username: import.meta.env.VITE_DEV_USERNAME,
            warehouse: import.meta.env.VITE_DEV_WAREHOUSE,
        };
    },
    isDevelopment: import.meta.env.DEV,
    showApiTestButton: import.meta.env.VITE_SHOW_API_TEST_BUTTON === 'true',
};
