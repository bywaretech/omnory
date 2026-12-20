import type { Mail, Mailer } from '../mailer.ts';

export class MemoryMailer implements Mailer {
  readonly sent: Mail[] = [];

  async send(mail: Mail) {
    this.sent.push(mail);
    if (this.sent.length > 200) this.sent.shift();
  }

  last(to: string): Mail | undefined {
    return this.sent.findLast((m) => m.to === to);
  }
}
