// Outgoing email (SPEC-identity §9): plain text only, so nothing a user typed can become HTML.
// Production sends through the SMTP server in SMTP_URL; development uses Mailpit on this machine;
// tests use the memory mailer. No tracking pixels or tracked links.
import nodemailer from 'nodemailer';
import type { MailConfig } from '../config/env.ts';

export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  close(): void;
}

export function smtpMailer(config: MailConfig): Mailer {
  const transport = nodemailer.createTransport(config.smtpUrl);
  return {
    async send(message) {
      await transport.sendMail({
        from: config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        // The message is built from our own text: it never reads files or fetches URLs (INP-6).
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    },
    close: () => transport.close(),
  };
}

/** Keeps every message in memory, for tests. */
export function memoryMailer(): Mailer & { readonly sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve();
    },
    close: () => undefined,
  };
}
