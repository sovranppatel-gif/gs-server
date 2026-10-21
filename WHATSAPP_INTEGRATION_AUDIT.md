# WhatsApp integration audit — 2026-10-21 (Asia/Kolkata)

Safe fixes are implemented locally. No deployment, live message, production database
write, registration, migration, app disconnection or subscription change was performed.
Existing unrelated Workshop edits and frontend package/lockfile edits were left intact.

## Findings and remaining blockers

| Finding | Evidence / implication |
| --- | --- |
| The local backend already has diagnostics schema 2, saved/environment bot controls, real event evidence, counts, worker and Coexistence diagnostics | The reported missing fields are consistent with an older backend or incorrect frontend API host. They are not caused by the frontend inventing these fields. A fresh authenticated response from production is required to distinguish those deployment causes. |
| Production health works | Read-only GET `https://gs-server-woad.vercel.app/api/health` returned 200, `mongoReady:true`, `readyState:1`. This does not establish Mongo transaction/worker readiness. |
| Production diagnostics require authentication | GET `/api/whatsapp/settings` returned 401 `Authorization required`. Its body/schema/revision, deployed bot environment flag, saved settings, queue counts and cron evidence could not be inspected. No credentials were fabricated or authentication bypassed. |
| Verification without a valid token is rejected | Public GET `/api/whatsapp/webhook` returned 403. The actual Meta verification handshake, incoming POSTs and configured callback remain unverified. |
| Local configured Meta token is rejected | Read-only phone-object GET using the existing local credentials returned Meta error **190 / HTTP 401**. Obtain a valid authorized token and verify asset permissions. It is unknown whether production has the same token. No token value was printed or changed. |
| Local database cannot be read | A connection with automatic collection/index creation disabled failed during SRV DNS resolution with `ECONNREFUSED`. No saved bot settings or counts were inferred from this failure. Production health's database result is separate. |
| Credential presence is insufficient | Local mode is live, environment auto replies are allowed, required credential keys and CRON_SECRET are set, and callback matches production. These are configuration facts only. Saved enablement, WABA/phone relationship, production token, app subscription, registration and Coexistence remain unverified. |
| Cron deployment blocker corrected locally on 2026-10-22 | Removed native minute cron from `vercel.json` for Hobby compatibility; retained the 60-second function budget and secured GET-compatible `/api/whatsapp/cron/tick` endpoint. An external every-minute scheduler is now required. See the current production setup guide. No scheduler was activated. |

The **confirmed credential blocker applies to local credentials**. There is no evidence
available in this session to name the exact deployed webhook/worker failure. Use the
new receipt, event and account fields to narrow it after deployment; do not report
unknown production fields as disabled, zero, registered or delivered.

## Fixes

- Retained schema version **2** with additive fields and existing response aliases.
  Revision is now a validated Git SHA from `VERCEL_GIT_COMMIT_SHA` / `BACKEND_REVISION`,
  or the explicit source release `whatsapp-2026-10-21.1`. `revisionSource` identifies
  the fallback; it is not presented as a Git commit.
- The frontend now marks a versioned response incomplete when revision, queue counts
  or incoming/accepted-reply timestamps are absent/malformed. Legacy responses still
  load; unavailable data is not fabricated.
- The existing Test connection action still reads Meta only and saves its audit result
  locally in settings. It now also scans WABA `phone_numbers` and `subscribed_apps`.
  Scans are paginated and bounded by time/pages; denied access, incomplete or malformed
  responses remain `not_verified`. Only a complete negative scan reports `not_found`.
  Successful WABA membership is required for cached `API_VALIDATED` readiness; changing
  WABA/phone/app or aging past 15 minutes invalidates that cached readiness.
- Added signed HTTP receipt summary: timestamp, matched/queued/duplicate counts and
  fixed reasons (`waba_mismatch`, `phone_number_mismatch`, `unsupported_object`,
  `unsupported_field_or_product`, `no_supported_events`). This exposes callbacks that
  previously returned 200 while silently filtering every event. It stores no body,
  customer text, phone, token or secret. It uses the existing initialized settings
  singleton and never upserts missing bot settings. It records the latest receipt,
  not cumulative HTTP history. GET verification is not inbound message evidence.
- Invalid signatures log a fixed rejection reason. Existing raw-body HMAC verification,
  account/phone filters, unique event/message IDs, transactional event processing,
  automation matching, consent/handover, outbox dispatch and status handling remain.
- Provider error prose can echo customer content. New Meta failures retain error code
  and HTTP status without provider prose. Diagnostics suppress historical free-text
  worker/provider errors while preserving useful reply codes. Message history remains.
- Cron work now stops starting work after 20 seconds, leaving room for a final bounded
  Meta request under the 60-second function duration. Recipient enqueueing observes
  that deadline. Completion/error heartbeat writes are fenced by worker lease token.
  Normal database latency can still affect execution; verify function logs in production.
- Coexistence remains explicitly `not_verified`. Ordinary `messages` inbound is supported;
  Business App echo import/history/state synchronization is not implemented. Neither
  API access nor WABA membership proves Cloud API registration or Coexistence onboarding.

## Exact files changed by this task

Backend (`gs-server/`):

1. `.env.example` — optional revision configuration; no secrets.
2. `src/modules/whatsapp/whatsapp.diagnostics.js` — release/revision metadata.
3. `src/modules/whatsapp/whatsapp.service.js` — account/evidence/privacy diagnostics.
4. `src/modules/whatsapp/whatsapp.client.js` — read-only WABA/app checks and safe errors.
5. `src/modules/whatsapp/whatsapp.controller.js` — rejection reasons and cron time budget.
6. `src/modules/whatsapp/models/whatsappSettings.model.js` — additive evidence fields.
7. `src/modules/whatsapp/services/webhook.service.js` — filtered callback evidence.
8. `src/modules/whatsapp/services/worker.service.js` — deadlines and heartbeat fencing.
9. `tests/whatsapp.diagnostics.test.js` — revision validation.
10. `tests/whatsapp.production.test.js` — WABA pagination, callback reasons, privacy.
11. `WHATSAPP_PRODUCTION_SETUP.md` — refreshed validation boundaries.
12. `WHATSAPP_INTEGRATION_AUDIT.md` — this report.

Frontend (`gs-frontend/`):

1. `src/components/master-admin/whatsapp/whatsappDiagnostics.js` — stricter completeness.
2. `src/components/master-admin/whatsapp/WhatsAppSettingsPage.jsx` — account/receipt display.
3. `tests/whatsapp.diagnostics.test.js` — incomplete versioned response coverage.

No routes, contacts, templates, campaigns, schedules, history or automations were removed.
No Workshop implementation file was edited. `vercel.json` was audited and retained.

## Validation

- `gs-server`: `npm run test:whatsapp` — 105 tests passed using an isolated MongoDB 8.0.26
  replica set and mocked Meta sends. Test setup explicitly overrides developer credentials
  and uses a disposable database. Includes full signed callback → transaction → automation
  → mocked acceptance, deduplication, retries, bot switches, handover, campaigns, cron
  authentication, verification without DB, and diagnostics privacy.
- `gs-frontend`: `node --test tests/whatsapp.diagnostics.test.js` — 14 passed.
- `gs-frontend`: `npm run build` — passed; existing large-chunk warning remains.
- Backend has no build script; JavaScript modules are exercised by the test suite.
- Production verification is limited to the public GET results above. Real inbound,
  accepted automatic reply, delivery/read status and scheduled cron runs are **not verified**.

## Required deployment configuration

Use Vercel's **Production** environment, not browser environment variables:

| Variable | Requirement |
| --- | --- |
| `MONGO_URI` | Existing accessible MongoDB replica set / Atlas database; transactions required |
| `NODE_ENV` | `production` |
| `JWT_SECRET`, existing SMTP settings | Existing application production requirements |
| `WHATSAPP_ACCESS_TOKEN` | Valid token with messaging/management permissions and assigned WABA/phone assets |
| `WHATSAPP_PHONE_NUMBER_ID` | Actual Meta phone asset ID, not the visible telephone number |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | The WABA containing that phone |
| `WHATSAPP_APP_ID` | The app subscribed to that WABA; required for app-subscription diagnostics |
| `WHATSAPP_APP_SECRET` | That app's secret, for HMAC verification |
| `WHATSAPP_VERIFY_TOKEN` | Exact shared verification token entered in Meta; legacy `WHATSAPP_WEBHOOK_VERIFY_TOKEN` remains accepted |
| `WHATSAPP_WEBHOOK_URL` | `https://gs-server-woad.vercel.app/api/whatsapp/webhook` |
| `META_GRAPH_API_VERSION` | Supported version; current code default is `v26.0`; legacy `WHATSAPP_API_VERSION` accepted |
| `WHATSAPP_MODE`, `WHATSAPP_DRY_RUN` | Consistent values: `live` / `false` for intended live operation; `dry_run` / `true` for simulation |
| `WHATSAPP_AUTO_REPLY_ENABLED` | `true` only when intended; saved settings must separately have `autoReplyEnabled:true` |
| `CRON_SECRET` | Strong secret for the cron endpoint's Bearer authentication |
| `BACKEND_REVISION` | Optional Git SHA if Vercel commit metadata is unavailable; otherwise source release fallback |

Existing optional tunables: `WHATSAPP_BUSINESS_TIMEZONE`, `WHATSAPP_SEND_TIMEOUT_MS`
(1000–30000 ms), `WHATSAPP_MAX_RETRIES`. `WHATSAPP_TEST_RECIPIENT` is only an authorized
test reference; it is not a blanket restriction on the existing live sending features.
Frontend `VITE_API_BASE_URL` must be exactly `https://gs-server-woad.vercel.app`
(no trailing `/api`); it is embedded at build time. No secret belongs in a `VITE_*` value.

## Deployment and acceptance instructions

1. Review and deploy only the WhatsApp changes listed above from the existing repositories;
   do not sweep pre-existing Workshop/package edits into this release. Confirm Vercel
   backend project uses the repository root (empty/default Root Directory for the standalone
   `sovranppatel-gif/gs-server` repository, not a `gs-server` subfolder), serving `api/index.js`, and the production alias
   points to the intended deployment. Deploy backend before the rebuilt frontend.
2. Repair the rejected token in the appropriate environment through normal secret
   management. Do not change phone registration, migrate it or disconnect Business App.
   Keep automatic sending disabled during deployment checks if live sending has not
   been authorized; enabling a worker can drain existing queued messages/campaigns.
3. Configure an authorized external every-minute scheduler with the existing
   `CRON_SECRET` as a private Bearer header. Native Vercel cron is no longer declared.
   See `WHATSAPP_PRODUCTION_SETUP.md` for endpoint and monitoring details. Do not manually
   invoke cron/Process queue now merely as a read-only diagnostic: both can send messages.
4. Build/deploy the frontend with the API base above. Open
   `/master-admin/whatsapp/settings` in an existing authenticated admin session.
   Inspect its Settings API host, schema `2`, revision/source release, configuration,
   both saved/environment bot controls, enabled automation count, pending/failed events,
   and persisted worker/cron timestamps. GET Settings remains read-only and no-store.
5. Run **Test connection** (no messages sent). Resolve `not_found` WABA membership or
   app subscription; `not_verified` requires checking permissions, assets or query limits.
   Confirm number registration and, if needed, existing Coexistence onboarding in Meta.
   App subscription alone does not verify callback URL, messages field or delivery.
6. Verify Meta's exact HTTPS callback and `messages` field for the correct app/WABA.
   Match the app secret and verify token through secret management. Inspect Meta delivery
   logs plus the new signed receipt reasons; a receipt mismatch identifies which configured
   relationship to investigate. Business App echoes/history do not run the inbound bot.
7. Inspect actual external scheduler invocation logs and the separately stored cron completion.
   An authenticated request to the cron endpoint can be made manually by a secret holder,
   so timestamps alone do not prove Vercel scheduling. A manual admin worker run is tracked
   separately and cannot establish scheduled execution.
8. **Only after explicit live-message authorization**, use an approved test sender to send
   Hi to the existing business number. Follow distinct evidence: signed matching message
   event → processed outcome → saved real inbound → automation outbox → Meta accepted ID
   → delivered/read webhook. Review bot pause, opt-out, handover, no-match/cooldown, failed
   event/transaction errors and 24-hour window if any step stops. Preserve all records.

References: [Vercel cron plan limits](https://vercel.com/docs/cron-jobs/usage-and-pricing),
[Meta-owned Cloud API collection](https://www.postman.com/meta/whatsapp-business-platform/documentation/wlk6lh4/whatsapp-cloud-api),
[Meta Business App onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users).
Meta's direct documentation returned HTTP 429 during this audit; Coexistence was not
inferred from third-party descriptions or credential presence.
