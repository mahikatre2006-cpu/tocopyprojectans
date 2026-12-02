// Runtime configuration from Vite env vars (client/.env). Only VITE_* values reach the browser.
export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api";
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? "http://localhost:4000";
