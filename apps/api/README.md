# @omnory/api

Serviço externo opcional do Omnory. O app funciona inteiro sem ele; a API só entra quando o usuário cria uma conta para sincronizar entre dispositivos.

## Estrutura

```
src/
  main.ts                         inicialização: migrações, bucket, servidor, sweeper, shutdown
  app.ts                          servidor HTTP: CORS, headers, rota → handler, erros, logs
  container.ts                    injeção de dependências
  config/env.ts                   leitura e validação do ambiente
  routes/<recurso>/<recurso>.routes.ts             método + caminho → guard → controller
  middleware/<recurso>/<recurso>.guard.ts          sessão, entitlement + dispositivo, métricas
  controllers/<recurso>/<recurso>.controller.ts    validação de entrada e formato da resposta
  services/<recurso>/<recurso>.service.ts          regras de negócio e transações
  repositories/<recurso>/<recurso>.repository.ts   SQL de um agregado
  repositories/unit-of-work/unit-of-work.ts        transações entre repositórios
  infra/database/database.ts                       pool, transações e migrações
  infra/blob-store/<driver>/<driver>.store.ts      s3, filesystem, memory
  infra/mail/<driver>/<driver>.mailer.ts           smtp, log, memory (+ templates/)
  infra/billing/<provedor>/<provedor>.provider.ts  stripe, fake (+ billing.provider.ts)
  domain/                         planos, limites, constantes e tipos
  core/                           HTTP, erros, validação, roteador, logs, métricas, crypto
migrations/                       SQL versionado, aplicado com advisory lock
test/                             integração contra Postgres e S3 reais
```

Convenção: pastas e arquivos em minúsculas e kebab-case (`rate-limit/rate-limit.service.ts`); classes em PascalCase (`RateLimitService`); o sufixo do arquivo indica a camada. Recursos atuais: `account`, `auth`, `billing`, `dev`, `health` e `sync` nas rotas e nos controllers; nos services, também `maintenance`, `metrics`, `plan`, `rate-limit` e `vault`.

## Endpoints (`/v1`, também servidos sob `/api/v1`)

| Método | Caminho                                     | Acesso                 | Função                                             |
| ------ | ------------------------------------------- | ---------------------- | -------------------------------------------------- |
| GET    | `/health`, `/plans`                         | público                | saúde e catálogo de planos                         |
| GET    | `/auth/challenge`                           | público                | desafio de prova de trabalho (anti-abuso)          |
| POST   | `/auth/code`, `/auth/verify`                | público                | login por código de e-mail (com desafio resolvido) |
| POST   | `/auth/mfa`                                 | ticket + código        | segunda etapa (TOTP ou recuperação)                |
| GET    | `/auth/sessions`                            | sessão                 | sessões ativas                                     |
| DELETE | `/auth/sessions`                            | sessão                 | encerra as outras sessões                          |
| GET    | `/account/mfa`                              | sessão                 | estado do 2FA                                      |
| POST   | `/account/mfa/setup`, `/enable`, `/disable` | sessão                 | configura, ativa e desativa o TOTP                 |
| POST   | `/auth/logout`                              | sessão                 | encerra a sessão                                   |
| GET    | `/account`                                  | sessão                 | conta, plano efetivo, assinatura e uso             |
| GET    | `/account/export`                           | sessão                 | exportação LGPD (sem conteúdo)                     |
| DELETE | `/account`                                  | sessão + confirmação   | exclusão definitiva                                |
| POST   | `/account/vaults`                           | sessão                 | cria cofre e primeiro dispositivo                  |
| DELETE | `/account/vaults/:vaultId`                  | sessão                 | apaga a cópia do servidor                          |
| POST   | `/account/entitlements`                     | sessão (dono)          | emite entitlement Ed25519 de 15 min                |
| POST   | `/billing/checkout`, `/portal`              | sessão                 | checkout e portal do provedor                      |
| POST   | `/billing/webhook/:provider`                | assinatura do provedor | eventos de assinatura (idempotentes)               |
| POST   | `/vaults/:id/devices`                       | entitlement + convite  | pareia dispositivo (limite do plano)               |
| POST   | `/vaults/:id/devices/recover`               | entitlement (dono)     | recupera dispositivo sem convite                   |
| GET    | `/vaults/:id/devices`, `/usage`             | entitlement + device   | dispositivos e uso                                 |
| DELETE | `/vaults/:id/devices/:deviceId`             | entitlement + device   | revoga dispositivo                                 |
| POST   | `/vaults/:id/invites`                       | entitlement + device   | convite de uso único (10 min)                      |
| POST   | `/vaults/:id/ops`                           | entitlement + device   | envia envelopes cifrados (cota)                    |
| GET    | `/vaults/:id/ops?since=`                    | entitlement + device   | recebe envelopes paginados                         |
| PUT    | `/vaults/:id/blobs/:key`                    | entitlement + device   | upload em streaming (limite por arquivo)           |
| GET    | `/vaults/:id/blobs/:key`                    | entitlement + device   | download                                           |
| DELETE | `/vaults/:id/blobs/:key`                    | entitlement + device   | remove blob                                        |
| POST   | `/vaults/:id/blobs/retain`                  | entitlement + device   | chaves em uso, para a coleta de lixo               |
| GET    | `/metrics`                                  | token Prometheus       | métricas                                           |

Os erros seguem `{ "error": "<código>", ...detalhes }`. Os principais:

| Código                 | Status | Significado                                                 |
| ---------------------- | ------ | ----------------------------------------------------------- |
| `quota_exceeded`       | 402    | Armazenamento do plano esgotado (`limitBytes`, `usedBytes`) |
| `device_limit`         | 402    | Limite de dispositivos do plano atingido                    |
| `vault_limit`          | 402    | Limite de cofres por conta atingido                         |
| `file_too_large`       | 413    | Arquivo acima do limite do plano                            |
| `entitlement_required` | 401    | Entitlement ausente, inválido ou expirado                   |
| `rate_limited`         | 429    | Excesso de requisições (com `Retry-After`)                  |

## Desenvolvimento

```bash
pnpm services:up                       # Postgres :55432 e S3 (SeaweedFS) :58333 em Docker
OMNORY_DATABASE_URL=postgres://omnory:omnory@127.0.0.1:55432/omnory \
OMNORY_MAIL=memory OMNORY_DEV_ROUTES=1 OMNORY_BILLING=fake pnpm api:dev
pnpm dev                               # app em :5173 com proxy /api → :8787
```

Em dev, `GET /v1/dev/mailbox?email=` devolve o último código enviado. O checkout fake conclui a assinatura ao abrir a URL retornada. As rotas de dev são recusadas com `NODE_ENV=production`.

Testes: `pnpm vitest run apps/api` (precisa de `pnpm services:up`; no CI, Postgres e S3 sobem como serviços).

## Configuração

Todas as variáveis estão comentadas em [deploy/.env.example](../../deploy/.env.example). Em produção a API recusa iniciar sem `OMNORY_SECRET`, `OMNORY_SIGNING_KEY`, URL pública HTTPS e drivers reais (S3 e SMTP), e também se rotas de dev, drivers fake, reset de banco ou multiplicador de rate limit estiverem ativos.

| Variável                                  | Uso                                                |
| ----------------------------------------- | -------------------------------------------------- |
| `OMNORY_DATABASE_URL`, `_SCHEMA`          | Postgres e schema opcional                         |
| `OMNORY_PUBLIC_URL`, `OMNORY_API_BASE`    | origem do app (retornos de checkout) e base da API |
| `OMNORY_SECRET`, `OMNORY_SIGNING_KEY`     | HMAC dos códigos e chave Ed25519 dos entitlements  |
| `OMNORY_BLOB_STORE`, `OMNORY_S3_*`        | `s3`, `fs` ou `memory`                             |
| `OMNORY_MAIL`, `OMNORY_SMTP_URL`, `_FROM` | `smtp`, `log` ou `memory`                          |
| `OMNORY_PLANS`, `OMNORY_PLANS_JSON`       | `off` para auto-hospedagem; catálogo customizado   |
| `OMNORY_BILLING`, `STRIPE_*`              | `stripe`, `fake` ou `none`; preços por plano       |
| `OMNORY_TRUST_PROXY`, `_ALLOWED_ORIGINS`  | IP real atrás do proxy; CORS (normalmente vazio)   |
| `OMNORY_METRICS_TOKEN`, `_LOG_LEVEL`      | métricas Prometheus e nível de log                 |

## Deploy

`deploy/compose.yml` sobe Postgres, a API e o Caddy, que serve o app com TLS automático e faz proxy de `/api` na mesma origem. O perfil `bundled-s3` acrescenta a SeaweedFS. Webhook do Stripe: `https://<domínio>/api/v1/billing/webhook/stripe`, com os eventos `checkout.session.completed` e `customer.subscription.*`.
