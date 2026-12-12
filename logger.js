import fs from "node:fs";
import path from "node:path";
import config from "./config.js";

const LOG_FILE = path.join(config.logDir, "access.log");

fs.mkdirSync(config.logDir, { recursive: true });

/** @type {import("node:fs").WriteStream} */
let logStream;
let currentLogSize = 0;

/** @returns {void} */
function openLog() {
  currentLogSize = fs.existsSync(LOG_FILE)
    ? fs.statSync(LOG_FILE).size
    : 0;

  logStream = fs.createWriteStream(LOG_FILE, { flags: "a" });
}

/** @returns {void} */
function rotateLogs() {
  logStream.end();

  const oldest = `${LOG_FILE}.${config.maxLogFiles}`;

  if (fs.existsSync(oldest)) {
    fs.unlinkSync(oldest);
  }

  for (let i = config.maxLogFiles - 1; i >= 1; i--) {
    const source = `${LOG_FILE}.${i}`;
    const destination = `${LOG_FILE}.${i + 1}`;

    if (fs.existsSync(source)) {
      fs.renameSync(source, destination);
    }
  }

  if (fs.existsSync(LOG_FILE)) {
    fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
  }

  openLog();
}

/**
 * @param {string} message
 * @returns {void}
 */
export function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  const size = Buffer.byteLength(line);

  if (currentLogSize + size > config.maxLogSize) {
    rotateLogs();
  }

  currentLogSize += size;
  logStream.write(line);
}

openLog();
