# AGENTS.md

CommonJS Node/Express 5 addon using `stremio-addon-sdk`; no build or typecheck step.

## Commands

- Run tests: `npm test`
- Single test file: `npm test -- test/streams.test.js`
- Single test case: `npm test -- test/streams.test.js -t "pattern"`
- Format / verify formatting: `npm run format` / `npm run check-formatting` (Prettier default config; pre-commit hook and CI enforce it)
- Run server: `npm start` (port `PORT`, default `61613`)
- Dev mode: `npm run dev` (`node --watch src/server.js --dev`)

CI (`.github/workflows/node.js.yml`) runs `npm ci`, `npm test`, `npm run check-formatting` on Node 22.

## Architecture

- `src/server.js` is the only entrypoint and starts the Express app exported by `src/addon.js`; tests import `src/addon.js` directly with `supertest`.
- `src/addon.js` owns the manifest, Stremio stream/catalog/meta handlers, and custom routes (`/`, `/configure`, `/getUrl/:ident`).
- `src/webshare.js` wraps the Webshare XML API; `src/meta.js` resolves titles via TMDB then Cinemeta; `src/streams.js` ranks/filters search results; `src/auth.js` handles login/session caching and retry.
- `src/errors.js` is the single source of user-facing error codes/messages (`AddonError(code)` + `classifyError`); recovery links/templates live in `src/recovery.js`, `src/html/`.
- `--dev` is detected from `process.argv` in `src/env.js` and `src/addon.js`: it switches manifest ID/name and advertised URLs to localhost. Production URLs are hardcoded to the Beamup host. README's `npm start -- --install` is stale; no such flag exists.
- `config/keys.js` is optional and gitignored (template: `config/keys.js.sample`). Without a TMDB key, `meta.js` tries `freekeys`, then Cinemeta.

## Testing gotchas

- Tests never hit the network. HTTP goes through `src/request.js` -> `needle`, and tests use `jest.mock("needle")` with the manual mock in `__mocks__/needle.js` (promise-based `needle()` plus callback/event API). `freekeys` is mocked where needed.
- Module-level TTL caches persist across tests. Clear them in `beforeEach`: `clearTokenCache()` (`src/auth.js`), `clearPlaybackUrlCache()` (`src/webshare.js`), `clearMetadataCache()` (`src/meta.js`).
- Route tests often mock `../src/webshare`, `../src/streams`, and `../src/meta`; check existing test setup before adding mocks.

## Constraints

- Never log credentials, tokens, cache keys, or cached values; cache summaries log only fixed names and aggregate counts.
- Keep playback/setup responses private and uncacheable (`Cache-Control: private, no-store` / `no-store`) and installation links credential-bearing.
- README documents behavior contracts (caching semantics, auth validation, playback cache); keep it in sync when changing those behaviors.
