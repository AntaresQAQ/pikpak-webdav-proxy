import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { promisify } from "node:util";
import { readEnv } from "../src/config.js";

const execFileAsync = promisify(execFile);
const configUrl = new URL("../src/config.js", import.meta.url).href;

/**
 * @param {import("node:test").TestContext} t
 * @param {string} key
 * @param {string | undefined} value
 * @returns {void}
 */
function setEnv(t, key, value) {
  const previous = process.env[key];
  t.after(() => {
    if (previous === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous;
    }
  });
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

/**
 * @param {Record<string, string>} [overrides]
 * @returns {Promise<import("../src/config.js").Config>}
 */
async function loadConfig(overrides = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("PWP_"))
  );
  const { stdout } = await execFileAsync(process.execPath, [
    "--input-type=module",
    "--eval",
    `import config from ${JSON.stringify(configUrl)}; console.log(JSON.stringify(config));`
  ], { env: { ...env, ...overrides } });
  return JSON.parse(stdout);
}

test("readEnv uses the default prefix and converts the requested type", (t) => {
  setEnv(t, "PWP_READ_ENV_TEST", " 12.5 ");

  assert.equal(readEnv("READ_ENV_TEST", "string"), " 12.5 ");
  assert.equal(readEnv("READ_ENV_TEST", "number"), 12.5);

  process.env.PWP_READ_ENV_TEST = "-2";
  assert.equal(readEnv("READ_ENV_TEST", "number"), -2);
  process.env.PWP_READ_ENV_TEST = "0";
  assert.equal(readEnv("READ_ENV_TEST", "number"), 0);
});

test("readEnv supports custom prefixes, including an empty prefix", (t) => {
  setEnv(t, "PWP_READ_ENV_TEST", "default");
  setEnv(t, "CUSTOM_READ_ENV_TEST", "custom");
  setEnv(t, "READ_ENV_TEST", "unprefixed");

  assert.equal(readEnv("READ_ENV_TEST", "string", "CUSTOM_"), "custom");
  assert.equal(readEnv("READ_ENV_TEST", "string", ""), "unprefixed");
});

test("readEnv returns undefined for missing, blank or invalid values", (t) => {
  setEnv(t, "PWP_READ_ENV_TEST", undefined);

  assert.equal(readEnv("READ_ENV_TEST", "string"), undefined);
  assert.equal(readEnv("READ_ENV_TEST", "number"), undefined);

  for (const value of ["", "   "]) {
    process.env.PWP_READ_ENV_TEST = value;
    assert.equal(readEnv("READ_ENV_TEST", "string"), undefined);
    assert.equal(readEnv("READ_ENV_TEST", "number"), undefined);
  }
  for (const value of ["invalid", "12files", "NaN", "Infinity", "-Infinity"]) {
    process.env.PWP_READ_ENV_TEST = value;
    assert.equal(readEnv("READ_ENV_TEST", "number"), undefined, value);
  }
});

test("readEnv parses non-negative safe integers", (t) => {
  setEnv(t, "PWP_READ_ENV_TEST", "42");
  assert.equal(readEnv("READ_ENV_TEST", "integer"), 42);

  process.env.PWP_READ_ENV_TEST = "0";
  assert.equal(readEnv("READ_ENV_TEST", "integer"), 0);

  for (const value of ["-1", "1.5", "9007199254740992", "invalid"]) {
    process.env.PWP_READ_ENV_TEST = value;
    assert.equal(readEnv("READ_ENV_TEST", "integer"), undefined, value);
  }
});

test("converts numeric environment overrides while preserving string settings", async () => {
  const config = await loadConfig({
    PWP_PORT: "8081",
    PWP_HOSTNAME: "0.0.0.0",
    PWP_MAX_LOG_SIZE: "2048",
    PWP_MAX_LOG_FILES: "3",
    PWP_TARGET: "https://example.com/dav",
    PWP_PROXY: "socks://127.0.0.1:1080",
    PWP_LOG_DIR: "/tmp/proxy-test-logs"
  });

  assert.deepEqual(config, {
    port: 8081,
    hostname: "0.0.0.0",
    maxLogSize: 2048,
    maxLogFiles: 3,
    target: "https://example.com/dav",
    proxy: "socks://127.0.0.1:1080",
    logDir: "/tmp/proxy-test-logs"
  });
});

test("supports the legacy proxy setting when the new setting is missing or blank", async () => {
  for (const overrides of [{}, { PWP_PROXY: "" }, { PWP_PROXY: "   " }]) {
    const config = await loadConfig({
      ...overrides,
      PWP_XRAY_PROXY: "socks5://127.0.0.1:1080"
    });

    assert.equal(config.proxy, "socks5://127.0.0.1:1080");
  }
});

test("prefers the new proxy setting over the legacy setting", async () => {
  const config = await loadConfig({
    PWP_PROXY: "http://127.0.0.1:9090",
    PWP_XRAY_PROXY: "socks5://127.0.0.1:1080"
  });

  assert.equal(config.proxy, "http://127.0.0.1:9090");
});

test("uses the default proxy when both settings are missing or blank", async () => {
  for (const overrides of [
    {},
    { PWP_PROXY: "", PWP_XRAY_PROXY: "" },
    { PWP_PROXY: "   ", PWP_XRAY_PROXY: "   " }
  ]) {
    const config = await loadConfig(overrides);

    assert.equal(config.proxy, "http://127.0.0.1:8080");
  }
});

test("preserves zero instead of falling back to defaults", async () => {
  const config = await loadConfig({
    PWP_PORT: "0",
    PWP_MAX_LOG_SIZE: "0",
    PWP_MAX_LOG_FILES: "0"
  });

  assert.equal(config.port, 0);
  assert.equal(config.maxLogSize, 0);
  assert.equal(config.maxLogFiles, 0);
});

test("uses defaults for missing or empty environment overrides", async () => {
  const missing = await loadConfig();
  const empty = await loadConfig({
    PWP_PORT: "",
    PWP_HOSTNAME: "",
    PWP_LOG_DIR: "",
    PWP_MAX_LOG_SIZE: "",
    PWP_MAX_LOG_FILES: ""
  });

  assert.deepEqual(empty, missing);
  assert.equal(missing.port, 6700);
  assert.equal(missing.hostname, "127.0.0.1");
  assert.equal(missing.logDir, "./logs");
  assert.equal(missing.maxLogSize, 10 * 1024 * 1024);
  assert.equal(missing.maxLogFiles, 5);
});

test("falls back to defaults for invalid numeric environment overrides", async () => {
  for (const value of [
    "invalid", "12files", "NaN", "Infinity", "-Infinity",
    "-1", "1.5", "9007199254740992", "   "
  ]) {
    const config = await loadConfig({
      PWP_PORT: value,
      PWP_MAX_LOG_SIZE: value,
      PWP_MAX_LOG_FILES: value
    });

    assert.equal(config.port, 6700, value);
    assert.equal(config.maxLogSize, 10 * 1024 * 1024, value);
    assert.equal(config.maxLogFiles, 5, value);
  }
});

test("converts the port without checking the port range", async () => {
  const config = await loadConfig({ PWP_PORT: "65536" });

  assert.equal(config.port, 65536);
});

test("passes URL settings through without validation", async () => {
  const config = await loadConfig({
    PWP_TARGET: "/relative/path",
    PWP_PROXY: "not a url"
  });

  assert.equal(config.target, "/relative/path");
  assert.equal(config.proxy, "not a url");
});
