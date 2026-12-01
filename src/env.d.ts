export {};

declare global {
    interface ImportMetaEnv {
        readonly VITE_DEV_AUTH_TOKEN?: string;
        readonly VITE_DEV_ENVIRONMENT?: string;
        readonly VITE_DEV_USERNAME?: string;
        readonly VITE_DEV_WAREHOUSE?: string;
        readonly VITE_SHOW_API_TEST_BUTTON?: string;
    }
}
