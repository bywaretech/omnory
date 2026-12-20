import type { RequestContext } from '../../core/context.ts';
import { notFound } from '../../core/errors.ts';
import { sendJson } from '../../core/http.ts';
import { normalizeEmail } from '../../core/validation.ts';
import type { Mailer } from '../../infra/mail/mailer.ts';
import { MemoryMailer } from '../../infra/mail/memory/memory.mailer.ts';

export class DevController {
  constructor(private readonly mailer: Mailer) {}

  mailbox = async (ctx: RequestContext) => {
    if (!(this.mailer instanceof MemoryMailer)) throw notFound();
    const mail = this.mailer.last(normalizeEmail(ctx.url.searchParams.get('email')));
    const code = mail ? /\b(\d{6})\b/.exec(mail.subject)?.[1] : undefined;
    if (!code) throw notFound();
    sendJson(ctx.res, 200, { code });
  };
}
