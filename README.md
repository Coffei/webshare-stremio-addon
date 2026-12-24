# Webshare Stremio Addon

<img src="src/static/logo.png" height="250px"/>

This addon enables streaming movies and series from Webshare.cz.

The main principles are simplicity and low-maintenance. For this reason there is no video catalog
which would provide high-quality content. This addon works by searching files directly on
webshare.cz. Note this may and does produce incorrect results, but you can usually quickly find the
correct streams.

Feel free to open up issues if you find any issues.

## How can I use it?

This addon is submitted to the community addon catalog. To install, just go Addons -> Community and search for `Webshare.cz`.

Alternative is to follow the link https://20317bf4c6c6-webshare-stremio-addon.baby-beamup.club/ and install from there.

Backup server, in case the official one above does not work, is located at
https://webshare-stremio-addon-fly.fly.dev. Only use it in case the main does not work.

You need to have valid Webshare.cz credentials and a premium account.

During setup you can optionally choose a preferred audio language, preferred maximum
resolution, and preferred maximum file size (decimal GB). These preferences apply to movie and episode
stream suggestions. Languages and resolutions are inferred from filenames; audio
tracks are not verified. Among similarly relevant matches, files within the preferred
size and resolution rank first, followed by preferred audio language. Other languages
and files exceeding the preferred limits remain available as fallbacks; files with
unknown resolution or size remain available. Leave the defaults for the original
ordering. To change preferences, configure
and install the addon again. Keep installation links private because they contain
account credentials.

## Development

Follow the usual steps:

- install dependencies - `npm install`
- create file `config/keys.js` from template `config/keys.js.sample` and fill in TMDB API key. This
  is not required but some features might require the API key to be present and working.
- install the addon in local stremio instance - `npm start -- --install`

See [Stremion Addon SDK](https://github.com/Stremio/stremio-addon-sdk) for more information.

Code is formatted and linted with [Biome](https://biomejs.dev/). Use `npm run format` to format
the code, `npm run lint` to check for lint issues, or `npm run check` to verify both.

Caches log aggregate summaries at most once per minute when
accessed. Counts are cumulative for each cache instance: `hits` reuse a completed
value, `misses` start a load, and `coalesced` requests share an existing load.
`expirations` count expired entries encountered during lookup; `evictions` count
entries removed at capacity, excluding explicit invalidations and clears.
`size` is the number of resident entries (including pending loads and expired
entries awaiting lookup or eviction), and `maxEntries` is the capacity. Summaries
contain no cache keys, credentials, tokens, or cached values. Idle caches do not log.

Authentication is checked through Webshare's `user_data` endpoint, following its
web client. An access-denied response discards the cached session and retries login
once when saved credentials are available. Playback requests carry only a token,
so a rejected token returns `auth_expired` with a setup link in JSON. Stremio Web's
player reports a playback error without displaying that JSON help link.
Successful checks are shared for 30 seconds in a bounded cache; revocation may
take up to that long to be noticed.
Only the validation result is cached, without storing returned account details.
Premium status does not determine whether a session is authenticated.

Playback URLs are cached on the server for 10 minutes, separately for each file
and token, with at most 500 entries. Concurrent lookups share one Webshare request;
failed lookups and missing or empty links are not cached. Session validation runs before
returning a cached link. Redirect responses remain private and uncacheable by
browsers or shared HTTP caches.
