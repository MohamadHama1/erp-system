// Sending identity emails without waiting for the mail server, so a response takes the same time
// whether or not an email went out (AUTH-5). Emails still being sent are tracked, so the app can
// wait for them when it closes.
//
// No email leaves a demo company (SPEC-website §9.3): not what someone in one does, and nothing to
// one of its people, whose addresses can't receive any. It's dropped here, and the log says so.
import type { FastifyRequest } from 'fastify';
import type { Mailer, MailMessage } from '../../mail/mailer.ts';
import { maskEmail } from '../../security/events.ts';
import { demoEmailDomain } from './demo.ts';

export type Deliver = (message: MailMessage) => void;

export function createDelivery(
  mailer: Mailer,
  pending: Set<Promise<void>>,
): (request: FastifyRequest) => Deliver {
  return (request) => (message) => {
    const fromDemo = request.identity !== null && request.identity.demoEndsAt !== null;
    if (fromDemo || message.to.toLowerCase().endsWith(`@${demoEmailDomain}`)) {
      request.log.info('mail: not sent, because it belongs to a demo company');
      return;
    }
    const sending: Promise<void> = mailer
      .send(message)
      .catch((error: unknown) => {
        const code = (error as { code?: string }).code ?? 'unknown';
        request.log.error({ mailError: code, to: maskEmail(message.to) }, 'mail: not sent');
      })
      .finally(() => pending.delete(sending));
    pending.add(sending);
  };
}

export type AfterAnswer = (task: () => Promise<void>) => void;

/**
 * Work that mustn't hold up the answer, such as making a link only some emails get, so the answer
 * takes the same time for every email (AUTH-5). It starts once the answer is on its way, and is
 * tracked like an email, so the app waits for it when it closes. A failure is logged.
 */
export function createAfterAnswer(
  pending: Set<Promise<void>>,
): (request: FastifyRequest) => AfterAnswer {
  return (request) => (task) => {
    const running: Promise<void> = new Promise<void>((resolve) => setImmediate(resolve))
      .then(task)
      .catch((error: unknown) => {
        request.log.error({ err: error }, 'work after the answer failed');
      })
      .finally(() => pending.delete(running));
    pending.add(running);
  };
}
