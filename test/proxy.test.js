import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import { Agent, ProxyAgent } from "undici";
import { createProxyServer } from "../src/proxy.js";

/**
 * @typedef {import("node:http").IncomingHttpHeaders} IncomingHttpHeaders
 * @typedef {object} TestResponse
 * @property {number | undefined} statusCode
 * @property {IncomingHttpHeaders} headers
 * @property {Buffer} body
 */

/**
 * @param {import("node:test").TestContext} t
 * @param {import("node:http").Server} server
 * @returns {Promise<string>}
 */
async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  return `http://127.0.0.1:${address.port}`;
}

/**
 * @param {import("node:stream").Readable} stream
 * @returns {Promise<Buffer>}
 */
async function readBody(stream) {
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * @param {string} url
 * @param {import("node:http").RequestOptions} [options]
 * @param {string | Uint8Array} [body]
 * @returns {Promise<TestResponse>}
 */
async function request(url, options = {}, body) {
  const req = http.request(url, options);
  const response = once(req, "response");
  req.end(body);
  const [res] = await response;
  return {
    statusCode: res.statusCode,
    headers: res.headers,
    body: await readBody(res)
  };
}

/**
 * @param {import("node:test").TestContext} t
 * @param {import("node:http").RequestListener} handler
 * @param {string} [basePath]
 * @returns {Promise<{url: string, upstream: string, logs: string[]}>}
 */
async function fixture(t, handler, basePath = "") {
  const upstream = await listen(t, http.createServer(handler));
  const dispatcher = new Agent();
  t.after(() => dispatcher.destroy());
  /** @type {string[]} */
  const logs = [];
  const url = await listen(t, createProxyServer({
    target: upstream + basePath,
    dispatcher,
    log: (message) => logs.push(message)
  }));
  return { url, upstream, logs };
}

test("forwards WebDAV XML, paths and end-to-end headers", async (t) => {
  /** @type {{method?: string, url?: string, headers: IncomingHttpHeaders, body: string} | undefined} */
  let received;
  const xml = "<propfind xmlns=\"DAV:\"><allprop/></propfind>";
  const { url, upstream, logs } = await fixture(t, async (req, res) => {
    received = {
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: (await readBody(req)).toString()
    };
    res.writeHead(207, {
      "content-type": "application/xml",
      "set-cookie": ["first=1", "second=2"],
      connection: ["keep-alive", "X-Upstream-Hop"],
      "x-upstream-hop": "remove",
      "proxy-authenticate": "Basic"
    });
    res.end("<multistatus xmlns=\"DAV:\"/>");
  }, "/dav/");

  const response = await request(url, {
    method: "PROPFIND",
    path: "/folder%20name/file%2Fname?download=1",
    headers: {
      authorization: "Basic dGVzdDp0ZXN0",
      "content-type": "application/xml",
      "content-length": Buffer.byteLength(xml),
      depth: "1",
      expect: "100-continue",
      connection: "keep-alive, X-Remove-Me",
      "x-remove-me": "remove",
      "proxy-authorization": "Basic ZG9ub3Q6Zm9yd2FyZA==",
      "proxy-connection": "keep-alive",
      te: "trailers",
      upgrade: "websocket"
    }
  }, xml);

  assert.ok(received);
  assert.equal(received.method, "PROPFIND");
  assert.equal(received.url, "/dav/folder%20name/file%2Fname?download=1");
  assert.equal(received.body, xml);
  assert.equal(received.headers.host, new URL(upstream).host);
  assert.equal(received.headers.authorization, "Basic dGVzdDp0ZXN0");
  assert.equal(received.headers.depth, "1");
  for (const header of [
    "proxy-authorization", "proxy-connection", "x-remove-me",
    "te", "upgrade", "expect", "x-forwarded-for"
  ]) {
    assert.equal(received.headers[header], undefined, header);
  }
  assert.equal(response.statusCode, 207);
  assert.equal(response.headers["content-type"], "application/xml");
  assert.deepEqual(response.headers["set-cookie"], ["first=1", "second=2"]);
  assert.equal(response.headers["x-upstream-hop"], undefined);
  assert.equal(response.headers["proxy-authenticate"], undefined);
  assert.equal(response.body.toString(), "<multistatus xmlns=\"DAV:\"/>");
  assert.ok(logs.some((line) =>
    /"PROPFIND \/folder%20name\/file%2Fname\?download=1" 207 \d+ms$/.test(line)));
});

test("preserves WebDAV methods and operation headers", async (t) => {
  /** @type {{method?: string, headers: IncomingHttpHeaders}[]} */
  const received = [];
  const { url } = await fixture(t, (req, res) => {
    received.push({ method: req.method, headers: req.headers });
    res.writeHead(204);
    res.end();
  });
  const methods = ["MKCOL", "COPY", "MOVE", "LOCK", "UNLOCK", "DELETE", "OPTIONS"];

  for (const method of methods) {
    const response = await request(url, {
      method,
      headers: {
        destination: "https://dav.pikpak.ai/new-path",
        overwrite: "F",
        "lock-token": "<opaquelocktoken:test>"
      }
    });
    assert.equal(response.statusCode, 204, method);
  }

  assert.deepEqual(received.map(({ method }) => method), methods);
  for (const { headers } of received) {
    assert.equal(headers.destination, "https://dav.pikpak.ai/new-path");
    assert.equal(headers.overwrite, "F");
    assert.equal(headers["lock-token"], "<opaquelocktoken:test>");
  }
});

test("streams uploads and downloads without waiting for the complete body", {
  timeout: 5000
}, async (t) => {
  const { url } = await fixture(t, (req, res) => {
    req.on("data", (chunk) => res.write(chunk));
    req.on("end", () => res.end());
  });
  const req = http.request(url, { method: "PUT" });
  t.after(() => req.destroy());
  const response = once(req, "response");
  req.write("first chunk");
  const [res] = await response;
  /** @type {Buffer[]} */
  const chunks = [];
  res.on("data", (/** @type {Buffer} */ chunk) => chunks.push(chunk));
  await once(res, "data");
  assert.equal(req.writableEnded, false);

  const ended = once(res, "end");
  req.end("second chunk");
  await ended;
  assert.equal(Buffer.concat(chunks).toString(), "first chunksecond chunk");
});

test("preserves range responses and compressed bytes", async (t) => {
  const compressed = gzipSync("partial file content");
  /** @type {IncomingHttpHeaders | undefined} */
  let headers;
  const { url } = await fixture(t, (req, res) => {
    headers = req.headers;
    res.writeHead(206, {
      "content-type": "application/octet-stream",
      "content-encoding": "gzip",
      "content-length": compressed.length,
      "content-range": "bytes 0-19/100",
      etag: "\"file-version\""
    });
    res.end(compressed);
  });

  const response = await request(url, {
    headers: { range: "bytes=0-19", "if-range": "\"file-version\"" }
  });

  assert.ok(headers);
  assert.equal(headers.range, "bytes=0-19");
  assert.equal(headers["if-range"], "\"file-version\"");
  assert.equal(response.statusCode, 206);
  assert.equal(response.headers["content-encoding"], "gzip");
  assert.equal(response.headers["content-length"], String(compressed.length));
  assert.equal(response.headers["content-range"], "bytes 0-19/100");
  assert.equal(response.headers.etag, "\"file-version\"");
  assert.deepEqual(response.body, compressed);
});

test("forwards HEAD metadata without a response body", async (t) => {
  const { url } = await fixture(t, (req, res) => {
    res.writeHead(200, { "content-length": "12345" });
    res.end();
  });

  const response = await request(url, { method: "HEAD" });

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["content-length"], "12345");
  assert.equal(response.body.length, 0);
});

test("does not follow redirects or replace upstream error responses", async (t) => {
  /** @type {(string | undefined)[]} */
  const paths = [];
  const { url } = await fixture(t, (req, res) => {
    paths.push(req.url);
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "/elsewhere" });
      res.end("redirect");
    } else {
      res.writeHead(403);
      res.end("access denied");
    }
  });

  const redirect = await request(url, { path: "/redirect" });
  const forbidden = await request(url, { path: "/private" });

  assert.equal(redirect.statusCode, 302);
  assert.equal(redirect.headers.location, "/elsewhere");
  assert.equal(redirect.body.toString(), "redirect");
  assert.equal(forbidden.statusCode, 403);
  assert.equal(forbidden.body.toString(), "access denied");
  assert.deepEqual(paths, ["/redirect", "/private"]);
});

test("returns 502 and logs upstream connection failures", async (t) => {
  const { url, logs } = await fixture(t, (req) => req.socket.destroy());

  const response = await request(url);

  assert.equal(response.statusCode, 502);
  assert.equal(response.headers["content-type"], "text/plain");
  assert.equal(response.body.toString(), "Bad Gateway");
  assert.ok(logs.some((line) => line.startsWith("[proxy error] GET / ")));
  assert.ok(logs.some((line) => /"GET \/" 502 \d+ms$/.test(line)));
});

test("can return 502 after an upstream failure while reading an upload", async (t) => {
  const { url, logs } = await fixture(t, (req) => {
    req.once("data", () => req.socket.destroy());
  });
  const req = http.request(url, { method: "PUT" });
  t.after(() => req.destroy());
  const response = once(req, "response");
  req.write("partial upload");
  const [res] = await response;
  const body = await readBody(res);
  req.end();

  assert.equal(res.statusCode, 502);
  assert.equal(body.toString(), "Bad Gateway");
  assert.ok(logs.some((line) => line.startsWith("[proxy error] PUT / ")));
});

test("terminates a broken upstream response without appending a 502 body", {
  timeout: 5000
}, async (t) => {
  /** @type {import("node:http").ServerResponse | undefined} */
  let upstreamResponse;
  const { url } = await fixture(t, (req, res) => {
    upstreamResponse = res;
    res.writeHead(200, { "content-length": "100" });
    res.write("partial");
  });
  const req = http.get(url);
  const [res] = await once(req, "response");
  const firstChunk = once(res, "data");
  const body = readBody(res);
  const failed = assert.rejects(body, /aborted|premature close/i);
  await firstChunk;
  assert.ok(upstreamResponse);
  upstreamResponse.destroy();

  await failed;
  assert.equal(res.statusCode, 200);
  assert.equal(res.complete, false);
});

test("aborts the upstream download when the client disconnects", {
  timeout: 5000
}, async (t) => {
  /** @type {PromiseWithResolvers<void>} */
  const closed = Promise.withResolvers();
  const { url } = await fixture(t, (req, res) => {
    res.on("close", closed.resolve);
    res.write("first chunk");
  });
  const req = http.get(url);
  const [res] = await once(req, "response");
  await once(res, "data");
  res.destroy();

  await closed.promise;
});

test("aborts the upstream upload when the client disconnects", {
  timeout: 5000
}, async (t) => {
  /** @type {PromiseWithResolvers<Buffer>} */
  const started = Promise.withResolvers();
  /** @type {PromiseWithResolvers<void>} */
  const aborted = Promise.withResolvers();
  const { url } = await fixture(t, (req) => {
    req.on("data", started.resolve);
    req.on("aborted", aborted.resolve);
    req.on("error", () => {});
  });
  const req = http.request(url, { method: "PUT" });
  req.on("error", () => {});
  t.after(() => req.destroy());
  req.write("partial upload");
  await started.promise;
  req.destroy();

  await aborted.promise;
});

test("routes through the configured ProxyAgent instead of connecting directly", async (t) => {
  /** @type {{url?: string, host?: string} | undefined} */
  let received;
  const proxyUrl = await listen(t, http.createServer((req, res) => {
    received = { url: req.url, host: req.headers.host };
    res.writeHead(207);
    res.end("proxied");
  }));
  const dispatcher = new ProxyAgent(proxyUrl);
  t.after(() => dispatcher.destroy());
  const url = await listen(t, createProxyServer({
    target: "http://webdav.invalid",
    dispatcher,
    log: () => {}
  }));

  const response = await request(url, { method: "PROPFIND", path: "/files" });

  assert.deepEqual(received, {
    url: "http://webdav.invalid/files",
    host: "webdav.invalid"
  });
  assert.equal(response.statusCode, 207);
  assert.equal(response.body.toString(), "proxied");
});
