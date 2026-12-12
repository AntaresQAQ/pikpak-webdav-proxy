# PikPak WebDAV Proxy

A lightweight Node.js reverse proxy that forwards WebDAV requests to PikPak through an HTTP, HTTPS, or SOCKS5 upstream proxy. Built with [Undici](https://undici.nodejs.org/) and ES modules.

Uploads and downloads are streamed with backpressure instead of buffering entire files. WebDAV methods, authentication headers, range requests, compressed response bytes, and upstream status codes are forwarded. Hop-by-hop headers are removed, and upstream requests are aborted when clients disconnect.

## Requirements

- Node.js 22.19.0 or later and npm.
- A reachable upstream proxy. The default is `http://127.0.0.1:8080`.
- Any credentials required by the target WebDAV service.

## Quick start

```sh
git clone git@github.com:AntaresQAQ/pikpak-webdav-proxy.git
cd pikpak-webdav-proxy
npm ci

PWP_HOSTNAME=127.0.0.1 PWP_LOG_DIR=./logs npm start
```

Connect your WebDAV client to `http://127.0.0.1:6700/` and supply the credentials required by the target service. Start your upstream proxy before making requests.

To use a SOCKS5 proxy:

```sh
PWP_HOSTNAME=127.0.0.1 \
PWP_LOG_DIR=./logs \
PWP_XRAY_PROXY=socks5://127.0.0.1:1080 \
npm start
```

Both `socks://` and `socks5://` use SOCKS5. Undici currently marks SOCKS5 support as experimental.

## Configuration

Set environment variables before starting the process:

| Environment variable | Default | Description |
| --- | --- | --- |
| `PWP_HOSTNAME` | `0.0.0.0` | Interface or hostname to listen on. |
| `PWP_PORT` | `6700` | Listening port; `0` requests an available port. |
| `PWP_TARGET` | `https://dav.pikpak.ai` | Target WebDAV service URL. |
| `PWP_XRAY_PROXY` | `http://127.0.0.1:8080` | Upstream HTTP, HTTPS, or SOCKS5 proxy URL. |
| `PWP_LOG_DIR` | `/app/logs` | Directory containing `access.log` and rotated logs. |
| `PWP_MAX_LOG_SIZE` | `10485760` | Log rotation threshold in bytes (10 MiB). |
| `PWP_MAX_LOG_FILES` | `5` | Number of rotated log files to keep. |

The log directory is created automatically and must be writable. For local development, set `PWP_LOG_DIR=./logs` rather than relying on `/app/logs`.

Numeric settings accept non-negative safe integers. Missing, empty, whitespace-only, or invalid numeric values fall back to their defaults; `0` is preserved. Port ranges and URL validity are not checked by the configuration reader, so provide values supported by Node.js and Undici.

`.env` files are not loaded automatically. To use one with Node.js:

```sh
node --env-file=.env index.js
```

## Logging and deployment

Access logs include the client address, request method, URL, status code, and elapsed time. Upstream connection failures return `502 Bad Gateway`; a failed response that has already started is terminated instead.

The listener uses plain HTTP and does not add authentication of its own. The target WebDAV service remains responsible for authorization. Bind to a trusted interface, and use an authenticated TLS gateway if remote access is needed. The default `0.0.0.0` listener exposes the service on all IPv4 interfaces.

Startup output includes configuration values, and access logs include request URLs. Treat logs as sensitive, especially when proxy URLs contain credentials or request URLs contain tokens. Keep real credentials, private keys, `.env` files, and logs out of Git. Local environment files, common private-key formats, and runtime logs are ignored by this repository.

## Tests

```sh
npm test
```

The tests use Node.js's built-in test runner and local servers. They cover configuration parsing, WebDAV forwarding, streaming, header handling, ranges, compressed responses, upstream failures, client disconnects, and upstream proxy routing.

To include coverage:

```sh
npm test -- --experimental-test-coverage
```

## License

[MIT](LICENSE). Copyright (c) 2026 AntaresQAQ.
