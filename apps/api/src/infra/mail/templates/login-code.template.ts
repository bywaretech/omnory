import type { Mail } from '../mailer.ts';

export function loginCodeMail(to: string, code: string, locale: string): Mail {
  return locale.startsWith('pt')
    ? {
        to,
        subject: `Seu código Omnory: ${code}`,
        text: `Use o código ${code} para entrar no Omnory. Ele expira em 10 minutos.\n\nSe não foi você, ignore este e-mail: nada muda na sua conta.`,
      }
    : {
        to,
        subject: `Your Omnory code: ${code}`,
        text: `Use the code ${code} to sign in to Omnory. It expires in 10 minutes.\n\nIf this wasn't you, ignore this email: nothing changes on your account.`,
      };
}
