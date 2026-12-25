/** Minutes without activity before the admin logs out (server: IDLE_TTL in actions/auth.ts). */
export const IDLE_MINUTES = 30;
/** The warning with a countdown shows this many seconds before the logout. */
export const IDLE_WARNING_SECONDS = 60;
/** Longest an admin session lasts after the login, however active (a long shop day fits in). */
export const SESSION_MAX_HOURS = 16;
