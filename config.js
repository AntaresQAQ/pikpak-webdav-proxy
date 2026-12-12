const ENV_PERFIX = "PWP_"

const envConfig = Object.fromEntries(
  Object.entries(process.env)
    .filter(([k, v]) => k.startsWith(ENV_PERFIX) && !!v)
    .map(([k, v]) => [k.slice(ENV_PERFIX.length), v])
);

module.exports = {
  PORT: 6700,
  TARGET: "https://dav.pikpak.ai",
  XRAY_PROXY: "http://127.0.0.1:8080",
  LOG_DIR: "/app/logs",
  MAX_LOG_SIZE: 10 * 1024 * 1024, // 10 MB
  MAX_LOG_FILES: 5,
  ...envConfig,
};
