# FABTRACE V4 deployment notes

## Local emergency launch

From the project root:

```powershell
npm start
```

Open `http://localhost:5173/`. The server is zero-dependency and is required because ES modules and the Web Worker do not run from `file://`.

## Static package

Build the public runtime package:

```powershell
node tools/build-static.mjs
node deploy/static/tools/serve.mjs
```

The second command serves the current working directory, so run it from `deploy/static` if the default port is desired:

```powershell
Set-Location deploy/static
node tools/serve.mjs
```

Publish the contents of `deploy/static` to a static host such as Netlify or Cloudflare Pages. No build command, database or external API is required. The supplied `netlify.toml` and `_headers` preserve module/worker loading and avoid stale HTML.

## Hosting boundary

The static package intentionally contains only `index.html`, runtime `app/`, required local fonts/evidence, runtime `engine/`, the static server and deployment metadata. The full project archive retains tests, methodology and documentation. Do not publish the full project root when those materials must remain private.

## Browser requirements

Use a modern browser with ES modules, Web Workers, `canvas`, `dialog` and `ResizeObserver` support. Direct hash routes (`#entrance`, `#investigate`, `#discover`, `#challenge`, `#validate`, `#evidence`, `#method`, `#judge`) work as static resources because the server serves `index.html` for `/`; refresh a hash route rather than relying on server-side SPA rewrites.

