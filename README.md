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

PWP_HOSTNAME=127.0.0.1 npm start
```

Connect your WebDAV client to `http://127.0.0.1:6700/` and supply the credentials required by the target service. Start your upstream proxy before making requests.

To use a SOCKS5 proxy:

```sh
PWP_HOSTNAME=127.0.0.1 \
PWP_PROXY=socks5://127.0.0.1:1080 \
npm start
```

Both `socks://` and `socks5://` use SOCKS5. Undici currently marks SOCKS5 support as experimental.

## Docker

The image uses `node:26.15.0-alpine`, installs only production dependencies, and runs as the non-root `node` user.

The examples below use the GHCR `latest` image, available after the first stable release is published. To build locally instead, run `docker build -t pikpak-webdav-proxy .` and replace the GHCR image reference in either example with `pikpak-webdav-proxy`.

### Docker run

```sh
docker run -d \
  --name pikpak-webdav-proxy \
  --restart unless-stopped \
  -p 127.0.0.1:6700:6700 \
  --add-host=host.docker.internal:host-gateway \
  -e PWP_PROXY=http://host.docker.internal:8080 \
  --mount type=volume,source=pikpak-webdav-logs,target=/app/logs \
  ghcr.io/antaresqaq/pikpak-webdav-proxy:latest
```

### Docker Compose

Save the following as `compose.yaml`:

```yaml
services:
  proxy:
    image: ghcr.io/antaresqaq/pikpak-webdav-proxy:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:6700:6700"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      PWP_PROXY: http://host.docker.internal:8080
    volumes:
      - logs:/app/logs

volumes:
  logs:
    name: pikpak-webdav-logs
```

Start the service:

```sh
docker compose up -d
```

The image sets `PWP_HOSTNAME=0.0.0.0` inside the container so port publishing works; both examples only publish the port on the host's loopback interface. Logs are stored in `/app/logs`, backed by the `pikpak-webdav-logs` named volume.

`127.0.0.1` inside a container refers to that container, not the host. The examples map `host.docker.internal` to the host gateway on Linux. Docker Desktop provides this hostname automatically, so omit `--add-host` and `extra_hosts` there. The upstream proxy must listen on an interface reachable from the container; alternatively, use the address of a proxy container on a shared Docker network.

The build context only includes the application files, dependency manifests, and license. Local secrets, logs, Git history, and host dependencies are excluded by `.dockerignore`.

### Publishing versioned images

GitHub Actions builds Linux `amd64` and `arm64` images and publishes them to the GitHub Container Registry (GHCR) when a version tag matching `v*.*.*` is pushed. No Docker Hub account or additional registry secret is required: the workflow uses the built-in `GITHUB_TOKEN`.

After committing and pushing the Docker files and workflow, create and push a valid semantic version tag:

```sh
git tag v0.1.0
git push origin v0.1.0
```

This publishes:

```text
ghcr.io/antaresqaq/pikpak-webdav-proxy:0.1.0
ghcr.io/antaresqaq/pikpak-webdav-proxy:latest
```

Stable release tags update `latest`. Pre-release tags such as `v0.2.0-rc.1` publish their versioned image without updating `latest`.

New GHCR packages may initially be private. To allow anonymous pulls, change the package visibility to public in its GitHub package settings.

## Configuration

Set environment variables before starting the process:

| Environment variable | Default | Description |
| --- | --- | --- |
| `PWP_HOSTNAME` | `127.0.0.1` | Interface or hostname to listen on. |
| `PWP_PORT` | `6700` | Listening port; `0` requests an available port. |
| `PWP_TARGET` | `https://dav.pikpak.ai` | Target WebDAV service URL. |
| `PWP_PROXY` | `http://127.0.0.1:8080` | Upstream HTTP, HTTPS, or SOCKS5 proxy URL. |
| `PWP_LOG_DIR` | `./logs` | Directory containing `access.log` and rotated logs. |
| `PWP_MAX_LOG_SIZE` | `10485760` | Log rotation threshold in bytes (10 MiB). |
| `PWP_MAX_LOG_FILES` | `5` | Number of rotated log files to keep. |

`PWP_XRAY_PROXY` remains supported as a deprecated alias and will be removed in the next major version. A non-blank `PWP_PROXY` takes precedence; when it is missing, empty, or whitespace-only, `PWP_XRAY_PROXY` is used before falling back to the default.

By default, logs are written to `./logs` under the process's current working directory. The directory is created automatically, must be writable, and is ignored by Git.

Numeric settings accept non-negative safe integers. Missing, empty, whitespace-only, or invalid numeric values fall back to their defaults; `0` is preserved. Port ranges and URL validity are not checked by the configuration reader, so provide values supported by Node.js and Undici.

`.env` files are not loaded automatically. To use one with Node.js:

```sh
node --env-file=.env src/index.js
```

## Logging and deployment

Access logs include the client address, request method, URL, status code, and elapsed time. Upstream connection failures return `502 Bad Gateway`; a failed response that has already started is terminated instead.

The listener uses plain HTTP and does not add authentication of its own. The target WebDAV service remains responsible for authorization. The default `127.0.0.1` listener only accepts local connections. If remote access is needed, explicitly set `PWP_HOSTNAME` to a trusted interface and use an authenticated TLS gateway.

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
