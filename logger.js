const fs = require("fs");
const path = require("path");
const config = require("./config");

const LOG_FILE = path.join(config.LOG_DIR, "access.log");

fs.mkdirSync(config.LOG_DIR, { recursive: true });

let logStream;
let currentLogSize = 0;

function openLog() {
  currentLogSize = fs.existsSync(LOG_FILE)
    ? fs.statSync(LOG_FILE).size
    : 0;

  logStream = fs.createWriteStream(LOG_FILE, { flags: "a" });
}

function rotateLogs() {
  logStream.end();

  const oldest = `${LOG_FILE}.${config.MAX_LOG_FILES}`;

  if (fs.existsSync(oldest)) {
    fs.unlinkSync(oldest);
  }

  for (let i = config.MAX_LOG_FILES - 1; i >= 1; i--) {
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

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  const size = Buffer.byteLength(line);

  if (currentLogSize + size > config.MAX_LOG_SIZE) {
    rotateLogs();
  }

  currentLogSize += size;
  logStream.write(line);
}

openLog();

module.exports = {
  log
};
