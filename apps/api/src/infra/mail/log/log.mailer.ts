import type { Logger } from '../../../core/logger.ts';
import type { Mail, Mailer } from '../mailer.ts';

export class LogMailer implements Mailer {
  constructor(private readonly logger: Logger) {}

  async send(mail: Mail) {
    this.logger.log('warn', 'mail transport not configured; message printed for local use only', {
      subject: mail.subject,
      text: mail.text,
    });
  }
}
