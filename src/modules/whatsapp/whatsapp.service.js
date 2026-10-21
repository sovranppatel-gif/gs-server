import { runWorkerTick, getWorkerState } from "./services/worker.service.js";
import { WhatsAppSettings } from "./models/whatsappSettings.model.js";
import { safeError } from "./whatsapp.security.js";
import crypto from "crypto";
import { env } from "../../config/env.js";
import { WhatsAppTemplate } from "./models/whatsappTemplate.model.js";
import { WhatsAppMessage } from "./models/whatsappMessage.model.js";
import { WhatsAppConversation } from "./models/whatsappConversation.model.js";
import { WhatsAppWebhookEvent } from "./models/whatsappWebhookEvent.model.js";
import { WhatsAppAutomation } from "./models/whatsappAutomation.model.js";
import { getBotDiagnostics, getWorkerDiagnostics, getConfigurationDiagnostics, getDeploymentDiagnostics } from "./whatsapp.diagnostics.js";
import { getConnectionStatus, isDryRun } from "./whatsapp.config.js";
import { checkPhoneNumber } from "./whatsapp.client.js";
import { findOrCreateContact } from "./services/contact.service.js";
import { getOrOpenConversation, getConversation } from "./services/conversation.service.js";
import { createOutbound, dispatchMessage } from "./services/message.service.js";
import { templateSendability } from "./services/template.service.js";
import { ingestWebhook } from "./services/webhook.service.js";
import { getSettings, readSettings } from "./services/settings.service.js";
import { permissionsFor } from "./whatsapp.permissions.js";
import { assertObjectId, badRequest, HttpError, notFound } from "./whatsapp.utils.js";

/** Module-level operations that span several services. */

export async function getOverviewStatus(masterAdmin) {
  const [unread, handover, queued, failedEvents] = await Promise.all([
    WhatsAppConversation.countDocuments({ unreadCount: { $gt: 0 } }),
    WhatsAppConversation.countDocuments({ humanHandover: true }),
    WhatsAppMessage.countDocuments({ status: "queued" }),
    WhatsAppWebhookEvent.countDocuments({ status: "failed" }),
  ]);
  return { connection: getConnectionStatus(), counters: { unread, handover, queued, failedEvents }, permissions: permissionsFor(masterAdmin) };
}

export async function getSettingsView(masterAdmin) {
  const [settings, lastEvent, incoming, lastReply, failedReply, pending, failed, enabledAutomations, signedEvent, messageEvent, realCounts] = await Promise.all([
    readSettings(),
    WhatsAppWebhookEvent.findOne({ simulated: false }).sort({ receivedAt: -1 }).select('receivedAt eventType status processedAt').lean(),
    WhatsAppMessage.findOne({ direction: 'inbound', simulatedInbound: { $ne: true }, providerMessageId: { $not: /^wamid\.SIM\./ } }).sort({ timestamp: -1 }).select('timestamp').lean(),
    WhatsAppMessage.findOne({ origin: 'automation', dryRun: false, acceptedAt: { $ne: null } }).sort({ acceptedAt: -1 }).select('acceptedAt').lean(),
    WhatsAppMessage.findOne({ origin: 'automation', dryRun: false, status: 'failed' }).sort({ failedAt: -1 }).select('failedAt error').lean(),
    WhatsAppWebhookEvent.countDocuments({ status: { $in: ['received', 'processing'] } }),
    WhatsAppWebhookEvent.countDocuments({ status: 'failed' }),
    WhatsAppAutomation.countDocuments({ enabled: true }),
    WhatsAppWebhookEvent.findOne({ simulated: false, signatureVerified: true }).sort({ signatureVerifiedAt: -1 }).select('signatureVerifiedAt').lean(),
    WhatsAppWebhookEvent.findOne({ simulated: false, eventType: 'message' }).sort({ receivedAt: -1 }).select('receivedAt status processingOutcome processedAt').lean(),
    WhatsAppWebhookEvent.aggregate([{ $match: { simulated: false } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const connection = getConnectionStatus();
  const recentTest = settings.connectionTest;
  const testAge = Date.now() - new Date(recentTest?.testedAt).getTime();
  const currentTest = recentTest?.phoneNumberId === env.whatsappPhoneNumberId && recentTest?.businessAccountId === env.whatsappBusinessAccountId && recentTest?.appId === env.whatsappAppId && testAge >= 0 && testAge < 15 * 60 * 1000;
  const validated = currentTest && recentTest?.ok && recentTest.wabaMembership === 'verified';
  if (connection.canSendLive) connection.readiness = validated ? 'API_VALIDATED' : 'UNVERIFIED';
  const bot = getBotDiagnostics(settings, env, enabledAutomations);
  const worker = getWorkerDiagnostics(settings, getWorkerState(), {
    serverless: connection.runtime === 'serverless', cronConfigured: Boolean(env.cronSecret),
  });
  const counts = Object.fromEntries(['received', 'processing', 'processed', 'ignored', 'failed'].map((status) => [status, realCounts.find((row) => row._id === status)?.count || 0]));
  const safeSettings = Object.fromEntries(Object.entries(settings).filter(([key]) => !['workerLeaseToken', 'workerLockedUntil'].includes(key)));
  if (safeSettings.workerLastError) safeSettings.workerLastError = 'Worker failed; check server logs for the error code.';
  if (safeSettings.connectionTest?.error) safeSettings.connectionTest = { ...safeSettings.connectionTest, error: 'Meta connection check failed; run Test connection for current error codes.' };
  return {
    connection,
    webhook: {
      lastSignedReceipt: settings.webhookReceipt?.receivedAt ? settings.webhookReceipt : null,
      lastRealEventAt: lastEvent?.receivedAt || null, lastEventType: lastEvent?.eventType || '',
      verifyTokenConfigured: Boolean(env.whatsappVerifyToken), appSecretConfigured: Boolean(env.whatsappAppSecret),
      signatureRequired: true,
      status: lastEvent ? 'observed' : 'not_observed',
      reason: lastEvent ? 'A matching real webhook event is stored. Inspect signature evidence and processing state separately.' : 'No matching real webhook events are stored in retained history. Verify WABA/app subscription, messages field, callback delivery, signatures and account/phone identity.',
      lastSignedEventAt: signedEvent?.signatureVerifiedAt || null,
      signatureEvidence: signedEvent ? 'verified_event_recorded' : 'not_recorded',
      lastEventProcessingStatus: lastEvent?.status || null,
      lastEventProcessedAt: lastEvent?.processedAt || null,
      lastMessageEventAt: messageEvent?.receivedAt || null,
      lastMessageProcessingStatus: messageEvent?.status || null,
      lastMessageOutcome: messageEvent?.processingOutcome || '',
      realEventCounts: counts,
    },
    diagnostics: {
      schemaVersion: 2,
      deployment: { ...getDeploymentDiagnostics(), runtime: connection.runtime, environment: ['production', 'preview', 'development'].includes(process.env.VERCEL_ENV) ? process.env.VERCEL_ENV : env.nodeEnv === 'production' ? 'production' : 'development' },
      account: {
        testedAt: recentTest?.testedAt || null, evidenceCurrent: Boolean(currentTest),
        phoneAccess: currentTest && recentTest?.ok ? 'verified' : 'not_verified',
        wabaMembership: currentTest ? recentTest.wabaMembership || 'not_verified' : 'not_verified',
        appSubscription: currentTest ? recentTest.appSubscription || 'not_verified' : 'not_verified',
        registrationStatus: 'not_verified',
        reason: 'Test connection reads the phone object, WABA phone_numbers and subscribed_apps. Missing permissions or incomplete pagination remain unverified. API access and asset membership do not prove registration, callback configuration, messages subscription or live delivery.',
      },
      configuration: getConfigurationDiagnostics(env),
      lastIncomingAt: incoming?.timestamp || null,
      lastAutoReplyAcceptedAt: lastReply?.acceptedAt || null,
      lastFailedReplyAt: failedReply?.failedAt || null,
      lastReplyError: failedReply?.error ? { code: /^[A-Z0-9_]{1,40}$/i.test(failedReply.error.code || '') ? failedReply.error.code : 'REPLY_FAILED', message: 'Reply failed; inspect the error code and message history.' } : null,
      botEnabled: bot.enabled,
      bot,
      pendingEvents: pending, failedEvents: failed,
      worker: { ...worker, lastError: worker.lastError ? 'Worker failed; check server logs for the error code.' : '' },
      connectionTest: safeSettings.connectionTest || null,
      coexistence: {
        status: 'not_verified', compatibility: 'cloud_api_messages_only',
        cloudApiInboundSupported: true, businessAppEchoImportSupported: false, historySyncSupported: false,
        reason: 'Credentials do not verify Business App and Cloud API Coexistence onboarding. This module handles the messages field; Business App echo/history synchronization is not implemented. App-only replies are not a substitute for Cloud API webhook delivery.',
      },
    },
    settings: safeSettings, permissions: permissionsFor(masterAdmin),
  };
}

export async function testConnection() {
  const result = await checkPhoneNumber();
  await getSettings();
  await WhatsAppSettings.updateOne({ key: 'default' }, { $set: { connectionTest: {
    testedAt: new Date(), ok: result.ok, error: result.ok ? '' : safeError(result.error.message), phoneNumberId: env.whatsappPhoneNumberId,
    businessAccountId: env.whatsappBusinessAccountId, appId: env.whatsappAppId,
    wabaMembership: result.data?.wabaMembership || 'not_verified', appSubscription: result.data?.appSubscription || 'not_verified',
  } } });
  if (!result.ok) throw new HttpError(result.error.code === 'NOT_READY' || result.error.code === 'DRY_RUN' ? 400 : 502, `Connection check failed: ${result.error.message}`);
  return { ...result.data, apiValidated: true, webhookValidated: false };
}

/** Business-initiated conversation: must use a template (no open 24h window). */
export async function startConversation({ phone, name, templateId, params }, by) {
  const template = await WhatsAppTemplate.findById(assertObjectId(templateId, "template id")).lean();
  if (!template) throw notFound("Template not found");
  const sendability = templateSendability(template);
  if (!sendability.allowed) throw badRequest(sendability.note);

  const contact = await findOrCreateContact({ phone });
  if (contact.optOut) throw badRequest("This contact has opted out of WhatsApp messages");
  if (name && !contact.displayName) {
    contact.displayName = name;
    await contact.save();
  }
  const { conversation } = await getOrOpenConversation(contact);
  if (conversation.status === "New") await WhatsAppConversation.updateOne({ _id: conversation._id }, { $set: { status: "Open" } });
  const message = await createOutbound({
    conversationId: conversation._id,
    contactId: contact._id,
    phone: contact.normalizedPhone,
    template: { name: template.name, language: template.language, params, bodyText: template.bodyText },
    origin: "agent",
    sentBy: by,
  });
  await dispatchMessage(message._id);
  return getConversation(conversation._id);
}

function requireDryRun() {
  if (!isDryRun()) throw new HttpError(403, "Simulation is only available while WHATSAPP_DRY_RUN is on");
}

/** Builds a Meta-shaped payload and runs it through the real webhook pipeline. */
export async function simulateInbound({ phone, text, name }) {
  requireDryRun();
  const id = `wamid.SIM.${crypto.randomUUID()}`;
  const body = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: env.whatsappBusinessAccountId || "SIMULATED",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: env.whatsappPhoneNumberId || "SIMULATED" },
              contacts: [{ wa_id: phone, profile: { name: name || "" } }],
              messages: [{ from: phone, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
            },
          },
        ],
      },
    ],
  };
  const summary = await ingestWebhook(body, { simulated: true });
  await runWorkerTick({ maxCampaignSends: 0, trigger: 'simulation' });
  const contactConversation = await WhatsAppMessage.findOne({ providerMessageId: id }).select("conversationId").lean();
  return { summary, providerMessageId: id, conversationId: contactConversation?.conversationId || null };
}

export async function simulateStatus({ providerMessageId, status }) {
  requireDryRun();
  const message = await WhatsAppMessage.findOne({ providerMessageId }).select("dryRun phone").lean();
  if (!message) throw notFound("Message not found");
  if (!message.dryRun) throw badRequest("Only dry-run messages can receive simulated statuses");
  const body = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: env.whatsappBusinessAccountId || "SIMULATED",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: env.whatsappPhoneNumberId || "SIMULATED" },
              statuses: [
                {
                  id: providerMessageId,
                  status,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  recipient_id: message.phone,
                  ...(status === "failed" ? { errors: [{ code: 131026, title: "Simulated failure (dry run)" }] } : {}),
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const summary = await ingestWebhook(body, { simulated: true });
  await runWorkerTick({ maxCampaignSends: 0, trigger: 'simulation' });
  return summary;
}
