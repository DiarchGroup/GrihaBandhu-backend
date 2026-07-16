import { Logger } from '@nestjs/common';

export const CHANNELS = ['IN_APP', 'EMAIL', 'SMS', 'WHATSAPP', 'PUSH'] as const;

export type Channel = (typeof CHANNELS)[number];

export interface RenderedMessage {
  channel: Channel;
  recipientUserId: string;
  subject?: string;
  body: string;
}

export interface DispatchResult {
  status: 'SENT' | 'FAILED';
  providerMessageId?: string;
  error?: string;
}

const logger = new Logger('NotificationDispatcher');

/**
 * One dispatcher per channel. IN_APP is satisfied by the persisted `notifications`
 * row itself, so it is a no-op success. The external channels are log-only stubs.
 *
 * ponytail: swap each external stub for a real provider (nodemailer/SES, Twilio,
 * WhatsApp Cloud API, FCM) when that channel is needed — add a config namespace +
 * validation.schema entry + .env.example key at that point, and make dispatch async.
 */
export const dispatchers: Record<
  Channel,
  (msg: RenderedMessage) => DispatchResult
> = {
  IN_APP: () => ({ status: 'SENT' }),
  EMAIL: (msg) => logStub('EMAIL', msg),
  SMS: (msg) => logStub('SMS', msg),
  WHATSAPP: (msg) => logStub('WHATSAPP', msg),
  PUSH: (msg) => logStub('PUSH', msg),
};

function logStub(channel: Channel, msg: RenderedMessage): DispatchResult {
  logger.log(
    `[stub ${channel}] -> user ${msg.recipientUserId}: ${msg.subject ?? ''} ${msg.body}`,
  );
  return { status: 'SENT' };
}
