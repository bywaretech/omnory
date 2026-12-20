# Operação da API

Guia para quem hospeda a própria instância com `deploy/compose.yml`.

## Primeira implantação

1. Copie `deploy/.env.example` para `deploy/.env` e preencha:
   - **Segredos:** `OMNORY_SECRET` com `openssl rand -base64 32`; `OMNORY_SIGNING_KEY` com o comando Node indicado no arquivo.
   - **E-mail:** SMTP.
   - **Armazenamento:** bucket S3.
   - **Stripe (opcional):** chaves e preço. Sem cobrança, use `OMNORY_PLANS=off`: todos ficam sem limites.
2. Se o app desktop for sincronizar, inclua as origens dele no CORS:
   ```
   OMNORY_ALLOWED_ORIGINS=tauri://localhost,http://tauri.localhost
   ```
   E gere o app com:
   ```
   VITE_OMNORY_API_URL=https://<domínio>/api pnpm desktop:build
   ```
3. `docker compose -f deploy/compose.yml up -d --build`. Com o S3 embutido, use também `--profile bundled-s3` e crie `deploy/s3.json` a partir de `s3.example.json`.
4. Opcional, só para cobrar: no Stripe, crie o preço do plano Pro e informe `STRIPE_PRICE_PRO`. Cadastre o webhook `https://<domínio>/api/v1/billing/webhook/stripe` com os eventos `checkout.session.completed` e `customer.subscription.created/updated/deleted`, e informe `STRIPE_WEBHOOK_SECRET`. Ative o Customer Portal.
5. Antes de cobrar, revise e publique `apps/web/public/legal/termos.html` e `privacidade.html`, que hoje são modelos.

A API recusa iniciar em produção com configuração insegura: segredo ou chave ausentes, URL sem HTTPS, drivers fake ou rotas de dev.

## Backup e restauração

O serviço `backup` executa `pg_dump --format=custom` a cada 24 h no volume `backups`, confere o arquivo com `pg_restore --list` e mantém os últimos `BACKUP_RETENTION_DAYS` (14). Copie esse volume para fora do servidor, por exemplo com `restic` ou `rclone` para outro provedor; um backup no mesmo disco não protege contra perda do host.

Os objetos do S3 (arquivos cifrados) não entram no dump. Ative versionamento ou replicação no bucket.

Para restaurar:

```bash
docker compose -f deploy/compose.yml stop api
docker compose -f deploy/compose.yml exec postgres dropdb -U omnory omnory
docker compose -f deploy/compose.yml exec postgres createdb -U omnory omnory
docker compose -f deploy/compose.yml run --rm -v omnory_backups:/backups backup \
  pg_restore --no-owner -d "$DATABASE_URL" /backups/omnory-<data>.dump
docker compose -f deploy/compose.yml start api
```

O procedimento foi testado restaurando um dump real num banco vazio. Teste a restauração periodicamente.

## Monitoramento

Defina `OMNORY_METRICS_TOKEN` e use `deploy/monitoring/prometheus.yml` e `alerts.yml`, validados com `promtool`:

| Alerta                     | Dispara quando                   |
| -------------------------- | -------------------------------- |
| `OmnoryApiDown`            | A API fica sem resposta          |
| `OmnoryServerErrors`       | Mais de 2% das respostas são 5xx |
| `OmnoryMaintenanceFailing` | A limpeza periódica falha        |
| `OmnoryMaintenanceStalled` | A limpeza não roda há 30 minutos |
| `OmnoryRateLimitSpike`     | Há um volume anormal de 429      |

Os logs saem em JSON no stdout, sem e-mail, IP, tokens ou conteúdo.

## Rotação de segredos

- **`OMNORY_SIGNING_KEY`:** pode ser trocada a qualquer momento. Entitlements antigos (no máximo 15 minutos) passam a ser recusados e os clientes pedem outro automaticamente.
- **`OMNORY_SECRET`:**
  1. Mova o valor atual para `OMNORY_SECRET_PREVIOUS` e defina um novo `OMNORY_SECRET`.
  2. Os segredos de verificação em duas etapas são lidos com o anterior e recifrados com o novo no próximo uso.
  3. Códigos de login e desafios em andamento expiram, o que é aceitável.
  4. Códigos de recuperação de 2FA continuam válidos enquanto `OMNORY_SECRET_PREVIOUS` estiver definido; peça aos usuários com 2FA que gerem novos antes de removê-lo.
- **Credenciais do S3, do SMTP e do Stripe:** troque no `.env` e reinicie a API.

## Incidentes

- **Dispositivo perdido:** o usuário pode revogar o dispositivo, sair de todas as outras sessões e usar "Trocar a chave e desconectar os outros" em Ajustes › Sincronização. Isso cria um cofre novo com chave nova e apaga a cópia antiga.
- **Abuso de envio de código:** aumente `OMNORY_POW_BITS` (16 por padrão; cada bit dobra o custo para o atacante) e acompanhe o alerta de 429.
- **Pedido de exclusão (LGPD):** o próprio usuário exclui a conta pelo app. Se for feito por suporte, use a mesma rota com a sessão dele; nunca apague direto no banco, senão os objetos no S3 não entram na fila de exclusão.

## Release desktop assinado e atualização automática

O workflow `Release` (tag `v*`) gera instaladores para macOS, Windows e Linux. Assinatura e updater ficam inativos até os segredos existirem, então builds de teste continuam funcionando sem certificados.

| Onde                | Nome                                                                    | Uso                                                                                      |
| ------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Secret              | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`                       | Developer ID Application (.p12 em base64)                                                |
| Secret              | `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Assinatura e notarização no macOS                                                        |
| Secret              | `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`                   | Certificado de code signing (.pfx em base64), importado no runner e usado por thumbprint |
| Secret              | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`       | Assina os pacotes do updater                                                             |
| Variable            | `TAURI_UPDATER_PUBKEY`                                                  | Chave pública correspondente, embutida no app                                            |
| Variable (opcional) | `OMNORY_UPDATER_URL`                                                    | Endpoint `latest.json`; padrão: release mais recente do GitHub                           |

Gerar o par de chaves do updater uma única vez, fora do repositório:

```sh
pnpm --filter @omnory/desktop tauri signer generate -w ~/.tauri/omnory-updater.key
```

Guarde a chave privada e a senha só nos secrets; a pública vai em `TAURI_UPDATER_PUBKEY`. O app verifica atualizações em segundo plano apenas em builds de release com a chave pública configurada, baixa o pacote, valida a assinatura e pergunta antes de reiniciar. Builds de desenvolvimento nunca consultam o updater. Perder a chave privada impede atualizar instalações existentes; trate-a como segredo de produção.

### Modelos da busca por significado

Por padrão, `pnpm models:fetch --yes` baixa os modelos (com SHA-256 conferido) para `apps/web/public/semantic/models/` antes do build, e o app os serve da própria origem. Para não incluí-los no pacote, hospede essa pasta em outra origem HTTPS e defina no build `VITE_OMNORY_MODELS_URL=https://<origem>/models/`. No web, `OMNORY_MODELS_ORIGIN=https://<origem>` libera o endereço no CSP do Caddy. O app confere o SHA-256 de cada arquivo contra `model-hashes.ts` (espelho de `scripts/fetch-semantic-model.mjs`, com teste) e guarda no IndexedDB. A origem precisa responder com `Access-Control-Allow-Origin` e aceitar `Range`.

## Restrições de acesso por país

As configurações da conta têm listas independentes para login/acesso à conta e download/recuperação da cópia na nuvem. Lista vazia permite todos os países. Quando existe uma restrição, IP sem país identificado é recusado. A regra de login é conferida na verificação por e-mail, na conclusão do MFA e nas chamadas autenticadas de conta. A regra de backup é conferida em exportação de conta, pareamento/recuperação e leituras do relay (operações, anexos e metadados), inclusive para credenciais já emitidas. Uploads continuam permitidos para manter a cópia remota atualizada.

1. Obtenha uma base **GeoLite2 Country ou GeoIP2 Country** em formato MMDB seguindo as [instruções oficiais](https://dev.maxmind.com/geoip/geolocate-an-ip/databases/), respeitando a licença do fornecedor. Coloque `GeoLite2-Country.mmdb` em `deploy/geoip/` (ignorado pelo Git).
2. Defina `OMNORY_GEO_DATABASE=/geoip/GeoLite2-Country.mmdb` em `deploy/.env`. A pasta é montada somente para leitura. Atualize a base regularmente e reinicie a API após substituí-la; o leitor carrega a base em memória na inicialização. Um caminho configurado inválido impede a inicialização.
3. Sem essa configuração, a interface mostra a dependência e não oferece ativar uma proteção sem efeito. Regras que já existam continuam bloqueando quando a geolocalização está indisponível.
4. `OMNORY_TRUST_PROXY=1` exige que a API só seja acessível pelo proxy controlado. O Caddy da implantação substitui `X-Forwarded-For` pelo IP da conexão e a API não tem porta publicada. Não exponha diretamente essa API: o cliente poderia forjar seu IP. Cabeçalhos como `CF-IPCountry` nunca são usados. Atrás de CDN, configure explicitamente a cadeia de proxies confiáveis antes de habilitar restrições.

A localização é estimada pelo IP de saída: VPNs/proxies podem mudar o país percebido. Não representa residência ou nacionalidade. A API impede salvar uma regra de login que exclua o país atual, mas uma viagem pode bloquear o acesso: inclua o destino antes de viajar. Para recuperação operacional, um administrador autenticado no banco pode limpar `login_countries` para a conta após verificar a identidade; o fluxo de login não possui bypass por e-mail ou código de recuperação MFA.

As regras protegem acesso ao servidor; não revogam dados já baixados, backups locais ou cópias administrativas do host. Consulta de país é local, sem serviço externo recebendo IPs. Nome, foto e listas de países são metadados da conta, exportáveis e removidos na exclusão da conta. A foto é opcional, reduzida a 256×256 no cliente e aceita pela API apenas como raster limitado (PNG/JPEG/WebP), sem URL externa ou SVG.

## Compartilhamento e indexação

A migração `005_workspace_sharing.sql` é aplicada pela inicialização normal da API. Publique API, web e Caddyfile juntos. Teste um link em janela sem sessão: edição exige login e senha; leitura exige senha; nenhum conteúdo ou título do workspace é retornado no shell inicial.

Para o desktop que aponta a uma API em outra origem, configure também `VITE_OMNORY_APP_URL=https://<origem-web>` no build. Sem esse valor, links gerados pelo desktop usam a origem da API e pressupõem a implantação padrão (app e `/api` no mesmo domínio).

Verifique `X-Robots-Tag` em `/`, `/share/<id>` e nas respostas autenticadas/não autenticadas da API. O HTML também inclui `noindex`. Não substitua isso por `Disallow: /`: o robô precisa ler a diretiva para retirar uma URL do índice. Uma URL já indexada pode depender de novo rastreamento para desaparecer; não use a ausência de resultados de busca como controle de acesso. Nenhum conteúdo de usuário é servido sem senha/autorização. O service worker só mantém o shell e assets do app, excluindo `/api/` do cache.

Convites por e-mail são disponibilizados na caixa da conta; esta versão não envia e-mail de convite. A senha deve ser combinada por outro canal. Os limites de dispositivos e armazenamento são do dono do workspace, inclusive para visitantes anônimos. Para liberar vagas, o dono pode revogar um compartilhamento ou remover um dispositivo. Acesso por país é verificado também nos downloads compartilhados.

## Canal ao vivo (WebSocket)

A sincronização ao vivo usa `wss://<domínio>/api/v1/vaults/<id>/live`. O Caddy da implantação já repassa o upgrade. Em outro proxy ou CDN, permita WebSocket e mantenha o tempo ocioso acima de 60 s. A API conecta ao Postgres com `LISTEN` para avisar todas as instâncias, então use uma conexão direta (não um pooler em modo transação). `OMNORY_LIVE_REVALIDATE_MS` (padrão 45000) controla a frequência com que sessões abertas são revalidadas; revogar compartilhamento, membro ou dispositivo revalida na hora; vencimentos valem em até esse intervalo. Se o canal estiver indisponível, o app volta ao polling de 20 s sem perda de dados. O mesmo canal leva edições e presença cifradas, em quadros de até 256 KiB; ajuste o limite do proxy se ele for menor.

Ao atualizar, publique a API e a web juntas: a web nova envia `base` no push e usa mensagens que uma API antiga ignora.

## Valkey

Opcional. Com `OMNORY_VALKEY_URL`, os limites de volume e os avisos ao vivo saem do Postgres; se o Valkey cair, a API volta ao Postgres sozinha. Não precisa de persistência nem de backup. No `deploy/compose.yml` ele já vem incluído e exige `VALKEY_PASSWORD` no `deploy/.env`, inclusive em instalações existentes.

## Atrás de um proxy ou CDN

Se a instância ficar atrás de outro proxy ou CDN, use `deploy/Caddyfile.proxied` e ajuste `trusted_proxies` às faixas de IP desse proxy, para que a API receba o IP real do visitante. Libere WebSocket e mantenha o tempo ocioso acima de 60 s. Alguns CDNs limitam o tamanho de cada pedido: anexos acima de 5 MiB sobem em partes. Configure no bucket uma regra que aborta multiparts incompletos após alguns dias; o usuário da API precisa de `s3:AbortMultipartUpload` e `s3:ListBucket`.
