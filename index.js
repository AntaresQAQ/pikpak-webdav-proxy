import { ProxyAgent } from "undici";
import config from "./config.js";
import { log } from "./logger.js";
import { createProxyServer } from "./proxy.js";

const dispatcher = new ProxyAgent(config.xrayProxy);
const server = createProxyServer({
  target: config.target,
  dispatcher,
  log
});

server.on("close", () => {
  dispatcher.close().catch((err) => log(`[proxy error] ${err.message}`));
});

server.listen(config.port, config.hostname, () => {
  console.log(`Config: ${JSON.stringify(config)}`);
});
