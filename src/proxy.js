import http from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * @typedef {import("undici").Dispatcher.ResponseData["headers"]} HttpHeaders
 * @typedef {object} ProxyOptions
 * @property {string} target
 * @property {import("undici").Dispatcher} dispatcher
 * @property {(message: string) => void} log
 */

const HOP_BY_HOP_HEADERS = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
];

/**
 * @param {HttpHeaders} headers
 * @returns {HttpHeaders}
 */
function forwardHeaders(headers) {
  const forwarded = { ...headers };
  const connectionHeaders = String(headers.connection || "").split(",");

  for (const header of [...HOP_BY_HOP_HEADERS, ...connectionHeaders]) {
    delete forwarded[header.trim().toLowerCase()];
  }

  return forwarded;
}

/**
 * @param {ProxyOptions} options
 * @returns {import("node:http").Server}
 */
export function createProxyServer({ target, dispatcher, log }) {
  const upstream = new URL(target);
  const basePath = upstream.pathname.replace(/\/$/, "");

  return http.createServer(async (req, res) => {
    const startTime = Date.now();
    const controller = new AbortController();
    /** @type {import("undici").Dispatcher.ResponseData["body"] | undefined} */
    let responseBody;
    const abort = () => controller.abort();
    const onClose = () => {
      if (!res.writableFinished) {
        abort();
      }
    };

    req.once("aborted", abort);
    res.once("close", onClose);
    res.once("finish", () => {
      log(
        `${req.socket.remoteAddress} ` +
        `"${req.method} ${req.url}" ` +
        `${res.statusCode} ` +
        `${Date.now() - startTime}ms`
      );
    });

    try {
      const headers = forwardHeaders(req.headers);
      headers.host = upstream.host;
      delete headers.expect;

      const hasBody = req.headers["content-length"] !== undefined ||
        req.headers["transfer-encoding"] !== undefined;
      const response = await dispatcher.request({
        origin: upstream.origin,
        path: basePath + req.url,
        method: /** @type {string} */ (req.method),
        headers,
        // Keep upstream failures from destroying the client socket before a 502.
        body: hasBody
          ? Readable.from(req.iterator({ destroyOnReturn: false }))
          : null,
        signal: controller.signal,
        headersTimeout: 0,
        bodyTimeout: 0
      });

      responseBody = response.body;
      res.writeHead(response.statusCode, forwardHeaders(response.headers));
      await pipeline(response.body, res);
    } catch (err) {
      responseBody?.destroy();
      const message = err instanceof Error ? err.message : String(err);
      log(`[proxy error] ${req.method} ${req.url} ${message}`);

      if (!res.destroyed) {
        if (res.headersSent) {
          res.destroy();
        } else {
          req.resume();
          res.writeHead(502, { "Content-Type": "text/plain" });
          res.end("Bad Gateway");
        }
      }
    } finally {
      req.off("aborted", abort);
      res.off("close", onClose);
    }
  });
}
