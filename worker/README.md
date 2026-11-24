# The CCOS API worker (`ccos-api`)

The app is hosted on the platform, and its REST API runs as a Cloudflare Worker
called `ccos-api`. Both serve the same Hono app, so there is one set of
endpoints and one set of business logic.

| Piece | Where |
|---|---|
| Endpoints and business logic | `src/api/app.ts` (and its `*.server.ts` modules) |
| Worker entry | `worker/api-entry.ts` |
| Worker config | `worker/wrangler.json` |
| Browser base address | `src/lib/api-base.ts`, set by `VITE_API_BASE` |
| Deploy | `worker/deploy.mjs` |

The Worker has no app framework around it, so `worker/runtime-shim.ts` stands in
for the framework's request helpers at bundle time and holds the incoming
request: the session cookie, the console cookie and the acting email all come
from it.

## Build and deploy

```powershell
npm run worker:build      # bundle worker/api-entry.ts -> worker/dist/api.js
npm run worker:deploy     # upload it to ccos-api and bind its secrets
```

`worker:deploy` reads `.env.txt` and sends the values the API reads
(`URL_DATABASE`, `TORSO_DATABASE_TOKEN`, `CCOS_SESSION_SECRET`, WorkOS and R2
settings) as encrypted secrets. Nothing is printed and no value is committed.
