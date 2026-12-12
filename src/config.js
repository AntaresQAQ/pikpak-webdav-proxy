/**
 * @typedef {object} Config
 * @property {number} port
 * @property {string} hostname
 * @property {string} target
 * @property {string} proxy
 * @property {string} logDir
 * @property {number} maxLogSize
 * @property {number} maxLogFiles
 */

/**
 * @overload
 * @param {string} key
 * @param {"string"} type
 * @param {string} [perfix]
 * @returns {string | undefined}
 */
/**
 * @overload
 * @param {string} key
 * @param {"number" | "integer"} type
 * @param {string} [perfix]
 * @returns {number | undefined}
 */
/**
 * @param {string} key
 * @param {"string" | "number" | "integer"} type
 * @param {string} [perfix]
 * @returns {string | number | undefined}
 */
export function readEnv(key, type, perfix = "PWP_") {
  const raw = process.env[perfix + key];
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }

  if (type === "number" || type === "integer") {
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      return undefined;
    }
    if (type === "integer" && (!Number.isSafeInteger(value) || value < 0)) {
      return undefined;
    }
    return value;
  }

  return raw;
}

/** @type {Config} */
const config = {
  port: readEnv("PORT", "integer") ?? 6700,
  hostname: readEnv("HOSTNAME", "string") ?? "127.0.0.1",
  target: readEnv("TARGET", "string") ?? "https://dav.pikpak.ai",
  proxy: readEnv("PROXY", "string")
    ?? readEnv("XRAY_PROXY", "string")
    ?? "http://127.0.0.1:8080",
  logDir: readEnv("LOG_DIR", "string") ?? "./logs",
  maxLogSize: readEnv("MAX_LOG_SIZE", "integer") ?? 10 * 1024 * 1024, // 10 MB
  maxLogFiles: readEnv("MAX_LOG_FILES", "integer") ?? 5,
};

export default config;
