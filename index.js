const http = require("http");
const httpProxy = require("http-proxy");
const { HttpsProxyAgent } = require("https-proxy-agent");

const config = require("./config");
const { log } = require("./logger");

const proxy = httpProxy.createProxyServer({
  target: config.TARGET,
  agent: new HttpsProxyAgent(config.XRAY_PROXY),
  changeOrigin: true,
  secure: true,
  xfwd: false,
  proxyTimeout: 0,
  timeout: 0
});

proxy.on("error", (err, req, res) => {
  log(`[proxy error] ${req.method} ${req.url} ${err.message}`);

  if (!res.headersSent) {
    res.writeHead(502, { "Content-Type": "text/plain" });
  }

  if (!res.destroyed) {
    res.end("Bad Gateway");
  }
});

const server = http.createServer((req, res) => {
  const startTime = Date.now();

  res.on("finish", () => {
    log(
      `${req.socket.remoteAddress} ` +
      `"${req.method} ${req.url}" ` +
      `${res.statusCode} ` +
      `${Date.now() - startTime}ms`
    );
  });

  req.headers.host = new URL(config.TARGET).host;

  delete req.headers["proxy-authorization"];
  delete req.headers["proxy-connection"];

  proxy.web(req, res);
});

server.listen(config.PORT, "0.0.0.0", () => {
  console.log(`Config: ${JSON.stringify(config)}`);
});
