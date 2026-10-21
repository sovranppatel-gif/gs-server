# Production WhatsApp version mismatch — deployment findings

Audit: 2026-10-21, Asia/Kolkata. Production is **not yet verified fixed**.
No deployment, credentials, subscriptions, phone registration or live messaging was changed.

Update 2026-10-22: removed the native minute cron from `vercel.json` to eliminate the
Hobby cron deployment rejection. No daily cron was substituted. The secured worker endpoint
is unchanged; an external every-minute scheduler is required and has not been activated.
See `WHATSAPP_PRODUCTION_SETUP.md` → Required external scheduler. The history below
describes the configuration before this local fix; no push or deployment was performed.

## Evidence collected directly

Both repositories started clean. After `git fetch origin`, both have zero commits
ahead/behind their tracked branch. `.env` is ignored and is not tracked in either repo.

| Repository | Branch | HEAD / origin/main | GitHub Vercel status |
| --- | --- | --- | --- |
| `sovranppatel-gif/gs-server` | `main` | `bb45be7d16576faccfb9bc7df65fe162c472cbd4` | failure |
| `sovranppatel-gif/gs-frontend` | `main` | `b79e16c357de45101dccc801dc1c1857531c48dd` | success |

The WhatsApp fixes are already committed and pushed. A missing Git push is not the problem.

Backend status history, read through authenticated GitHub CLI:

| Commit | Relevant change | Vercel status |
| --- | --- | --- |
| `08b8db9` | Last successful source reported by GitHub Production deployment records; old Settings shape | success |
| `f042c61` | Added `* * * * *` cron to `vercel.json` and 60-second function duration | failure |
| `11c084d` | Verification/setup fixes | failure |
| `1fe027d` | Bot/production diagnostics | failure |
| `3ce43df` | Schema 2 diagnostics | failure |
| `bb45be7` | Revision release, webhook/worker/account checks | failure |

Every failed status above links to `https://vercel.link/3Fpeeb1`, which redirects to
[Vercel cron usage and pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing).
Vercel documents that Hobby rejects schedules more frequent than daily; Pro/Enterprise
allow minute scheduling. This chronology and failure link strongly identify a cron-plan
deployment rejection. The account's actual plan and full deployment error have not been
read from the Vercel dashboard, so those details still require confirmation.

The successful GitHub Production deployment record for `08b8db9` includes later successful
redeploy statuses, most recently 2026-10-14. Redeploying that old deployment does not deploy
the current `main` branch. Do not use Redeploy on the old successful source again.

`git show 08b8db9:src/modules/whatsapp/whatsapp.service.js` confirms that its Settings response
has `connection`, `webhook`, `settings`, `permissions`, and **no `diagnostics` object**.
That precisely matches the owner's reported legacy contract. Failed new backend deployments
explain why the new frontend sees missing backend fields. The exact commit currently assigned
to `gs-server-woad.vercel.app` still needs Vercel alias/source confirmation; a GitHub deployment
record alone does not prove the live alias's commit.

Public production probes:

- Backend `/api/health`: HTTP 200, `mongoReady:true`.
- Backend `/api/whatsapp/settings`: HTTP 401 `Authorization required`; no authenticated
  response inspected. No login credentials or JWTs were fabricated.
- Frontend `https://www.growskillstech.com`: HTTP 200; served asset `/assets/index-B6zZ_ZIG.js`.
  That bundle includes `https://gs-server-woad.vercel.app`, schema/revision validation and
  the new source-release UI. This corroborates successful frontend rollout.

## Configuration audit

No `.vercel/project.json`, Vercel CLI login or Vercel environment credentials were available
locally. GitHub statuses identify Vercel team `sovranppatel-9262s-projects` and projects
`gs-server` / `gs-frontend`. They prove the integration receives these repositories' commits;
they do not reveal the current dashboard Production Branch or Root Directory.

The repositories are **separate repositories**, not one monorepo. At backend Git root,
`package.json`, `vercel.json`, `api/`, `src/` exist directly. Therefore the expected settings are:

| Vercel setting | Backend expected | Frontend expected | Actual dashboard value |
| --- | --- | --- | --- |
| Connected repository | `sovranppatel-gif/gs-server` | `sovranppatel-gif/gs-frontend` | Integration corroborated; dashboard not inspected |
| Production Branch | `main` | `main` | Not inspected |
| Root Directory | Empty/default repository root (`.`), **not `gs-server`** | Empty/default repository root (`.`), **not `gs-frontend`** | Not inspected |
| Framework | Other / Node function deployment | Vite | Not inspected |
| Install command | Default npm install or `npm ci` | Default npm install or `npm ci` | Not inspected |
| Build command | No custom build command; backend has no build script | `npm run build` | Not inspected |
| Output directory | No static `dist` override; default | `dist` | Not inspected |
| Production domain | `gs-server-woad.vercel.app` | `www.growskillstech.com` | Live hosts respond; current alias/source requires dashboard |

Do not run backend `npm start` as a build command: it starts a persistent listener.
The backend's `api/index.js` exports the Vercel function. `vercel.json` rewrites requests
to it; Express mounts `/api/whatsapp` and Settings at `/settings`, preserving the original
request path. There is no duplicate `/api` prefix or competing backend handler in the repo.
The tests exercise the actual Vercel adapter and authenticated Settings contract.

Frontend Vercel configuration serves the SPA and excludes `/api` from its catch-all.
Production uses the explicit external API base and does not depend on the development proxy.
`VITE_API_BASE_URL` is a build-time value and must be `https://gs-server-woad.vercel.app`
with no `/api` suffix. The live bundle already contains this host.

## Why localhost shows port 5174

`gs-frontend/vite.config.js` uses port 5174 and proxies `/api`, `/uploads` and `/socket.io`
to `http://127.0.0.1:3000`. In development, `src/utils/api.js` returns an empty API base
when the environment target is local. The browser therefore requests
`http://localhost:5174/api/whatsapp/settings`; Vite forwards it to the backend on port 3000.
This is expected and explains why local diagnostics use local backend code. The proxy is
not part of the deployed Vite build and cannot update Vercel's backend.

## Contract comparison

Current backend returns `data.diagnostics.schemaVersion:2`, deployment revision and release,
`connection.autoReplyAllowed`, saved/environment bot flags, enabled automation count,
pending/failed event counts, worker and cron evidence, and explicit Coexistence verification
status. The frontend validates these fields without inventing unavailable values.

On a Git deployment of current HEAD, revision should normally be `bb45be7d1657` with
`revisionSource:git_commit`. `diagnostics.deployment.release` is `whatsapp-2026-10-21.1`.
If Vercel commit metadata is unavailable, revision falls back to that source-release string.
The release string is not always the revision when Git metadata is present.

Bot and worker values need not equal localhost: production has independent saved settings,
environment controls and execution evidence. A truthful disabled/stale/not_verified status
is valid; the required fix is the complete versioned contract, not hardcoded green statuses.

## Exact deployment steps

1. In Vercel team `sovranppatel-9262s-projects`, open backend project `gs-server`.
   Open its latest failed deployment of **`bb45be7`** and read the deployment error.
   Confirm the cron-plan rejection. Review Settings → Git for repository/Production Branch
   and Settings → Build and Deployment for Root Directory/overrides against the table above.
2. The local configuration now removes the incompatible native cron. Configure an authorized
   external minute scheduler using the unchanged authenticated GET endpoint, following the
   production setup guide. Do not activate sending without authorization. No plan upgrade,
   scheduler creation or invocation was performed. Daily scheduling is unsuitable.
3. After review, commit this cron removal on top of **`bb45be7`** and deploy that new source
   as a Production deployment. Redeploying `bb45be7` alone still includes the incompatible
   native cron. Do not
   redeploy the old `08b8db9` deployment. Confirm deployment reaches Ready and the backend
   production domain is assigned to it. Inspect further errors if any; a local test pass
   does not guarantee Vercel deployment success.
4. Existing frontend commit **`b79e16c`** is already pushed and has successful Vercel status.
   No frontend rebuild is needed just to obtain backend fields. Rebuild only if dashboard
   API-base configuration or frontend code changes.
5. In an existing signed-in production admin session, open
   `/master-admin/whatsapp/settings`. DevTools → Network → select `settings` at the exact
   backend hostname → Response. Verify `success:true`, schema `2`, revision/source release,
   bot flags, worker and Coexistence objects; header `X-WhatsApp-Diagnostics-Version:2` and
   `Cache-Control:no-store`. Do not copy/share request Authorization headers or cookies.
6. Production is fixed for this mismatch only after that authenticated response passes.
   This does not establish message acceptance/delivery or Coexistence onboarding.

No application commit is missing from GitHub. To confirm the already-pushed source locally:

```powershell
Set-Location D:\growskillstech\gs-server
git fetch origin
git rev-parse HEAD
git rev-parse origin/main
git rev-list --left-right --count HEAD...origin/main
# Expected at audit: both bb45be7d16576faccfb9bc7df65fe162c472cbd4; counts 0 0

Set-Location D:\growskillstech\gs-frontend
git fetch origin
git rev-parse HEAD
git rev-parse origin/main
# Expected at audit: both b79e16c357de45101dccc801dc1c1857531c48dd
```

The 2026-10-22 fix changes `vercel.json` and updates the three deployment documents.
The following are manual steps only; no commit, push or deployment was performed:

```powershell
Set-Location D:\growskillstech\gs-server
git add -- vercel.json WHATSAPP_PRODUCTION_SETUP.md WHATSAPP_DEPLOYMENT_MISMATCH.md WHATSAPP_INTEGRATION_AUDIT.md
git commit -m "Remove Hobby-incompatible cron and document external WhatsApp scheduler"
git push origin main
```

That new configuration commit, if created, will contain `bb45be7` as an ancestor and may
trigger deployment automatically when pushed. Coordinate the required external scheduler
before relying on automatic replies or scheduled processing. No commit or push was performed.

## Remaining information needed from the dashboard

Only these items remain inaccessible from local files/GitHub:

1. Latest failed backend deployment → error/details screenshot or exact error text, showing
   source commit `bb45be7` and failure reason. Also confirm team plan from Billing/Plan.
2. Project Settings → Git: connected repository and Production Branch.
3. Project Settings → Build and Deployment: Root Directory, framework/build/output overrides.
4. Production deployment → Source commit and Domains: which deployment owns
   `gs-server-woad.vercel.app`.
5. After rollout, the authenticated Settings response's diagnostic fields or screenshot
   of Settings. Exclude tokens, cookies, secrets and customer content.

## Validation

- Backend: `npm run test:whatsapp` — 105 tests passed; isolated replica set and mocked sends.
- Frontend: `node --test tests/whatsapp.diagnostics.test.js` — 14 tests passed.
- Frontend: `npm run build` — passed, with the existing large-chunk warning.
- No Workshop files changed, no credentials modified, no live WhatsApp messages sent.

Sources: authenticated GitHub commit status and deployment APIs for the two repositories,
local Git objects and live public HTTP probes. Relevant provider documentation:
[cron plan limits](https://vercel.com/docs/cron-jobs/usage-and-pricing),
[build configuration and project root](https://vercel.com/docs/builds/configure-a-build).
