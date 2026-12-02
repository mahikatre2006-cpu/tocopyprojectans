// Ports used by the end-to-end run: separate from the development servers (4000 / 5173).
export const API_PORT = 4300;
export const CLIENT_PORT = 5190;
export const API_URL = `http://localhost:${API_PORT}/api`;
export const CLIENT_URL = `http://localhost:${CLIENT_PORT}`;

/** The environment of the end-to-end server (the config starts it; some tests restart it). */
export function serverEnv(testUri) {
  return {
    PORT: String(API_PORT),
    MONGODB_URI: testUri,
    CLIENT_ORIGIN: CLIENT_URL,
    LOG_LEVEL: "warn",
    BCRYPT_COST: "4", // fast hashing: the throwaway users do not need a strong cost
    RATE_LIMIT_MULTIPLIER: "50", // one machine signs in many users (refused in production)
  };
}
