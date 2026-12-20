# Modelo de ameaça

## Ativos

Conteúdo dos blocos, anexos, histórico, texto de OCR, buscas recentes, posições/estrutura, senha e chave de recuperação.

## Fronteiras

1. **Navegador/WebView** — mesma origem; extensões e o próprio navegador são confiáveis por definição (fora do escopo de proteção).
2. **Armazenamento local** (SQLite no desktop e IndexedDB web) — alvo de acesso casual, cópia de perfil, perda do dispositivo.
3. **Arquivos importados/colados** — potencialmente hostis.
4. **IPC desktop** — WebView ↔ Rust.
5. **Arquivos exportados/backups** — saem do controle do app.

## Ameaças e mitigações

| Ameaça                              | Mitigação                                                                                                                                                           | Limite                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Leitura do perfil por terceiro      | Cofre com XChaCha20‑Poly1305 por registro; índice nunca persistido; OCR/buscas cifrados                                                                             | Sem proteção ativa, dados ficam em claro (aviso nas configurações)   |
| Força bruta da senha                | Argon2id 64 MiB; atraso exponencial na tela de bloqueio                                                                                                             | Senhas fracas continuam fracas (mínimo 10 caracteres)                |
| Troca/adulteração de registros      | AAD por loja+id; falha de autenticação → quarentena, nunca sobrescrita                                                                                              | Remoção de registros inteiros não é detectável                       |
| XSS via conteúdo colado             | Renderização sem `innerHTML`, DOMPurify, CSP + Trusted Types, links restritos                                                                                       | `style-src 'unsafe-inline'`                                          |
| Arquivos maliciosos                 | MIME por assinatura, decodificação validada, SVG só em `<img>`, conteúdo desconhecido opaco                                                                         | Não abrimos arquivos externamente                                    |
| Zip bomb / path traversal em backup | Limites de tamanho/entradas, caminhos validados, checksums antes de aplicar                                                                                         | —                                                                    |
| Exfiltração pela rede               | Nenhuma transmissão externa antes de uma ação explícita de reprodução/abertura; CSP `connect-src 'self'`; teste E2E verifica zero requisições externas              | Usuário pode abrir links ou carregar o player YouTube explicitamente |
| IPC abusado                         | Comandos estreitos de salvar, abrir link e registrar captura opt-in; capability mínima, destino escolhido pelo usuário, escrita atômica, esquemas validados em Rust | —                                                                    |
| Perda de dados                      | Commit transacional antes de “Salvo”, retentativas, aviso ao sair com pendências, backups verificados, quarentena                                                   | Eviction do navegador sem `persist()`                                |

## Metadados observáveis

Sem sync ativo, nenhum conteúdo é transmitido a servidor de sync. O host web pode observar requisições de instalação/atualização de assets. Localmente, com cofre ativo, ficam visíveis: quantidade e tamanho aproximado dos registros, IDs (UUIDv7, que embutem data de criação), relação revisão→bloco e o keyring (parâmetros do KDF).

## Fora de escopo

Malware com acesso ao processo desbloqueado, administrador comprometido, captura de tela, extensões de navegador, código web servido maliciosamente por um host comprometido (preferir o app desktop ou hospedagem própria).

## Sincronização experimental

Com conta ativa, o servidor também guarda: e-mail, sessões (rótulo e datas), qual conta é dona de cada cofre, uso total, plano e estado da assinatura, além dos identificadores do provedor de pagamento (cliente e assinatura). O provedor (Stripe) recebe e-mail e dados de pagamento diretamente no checkout; a API nunca vê cartão. Entitlements Ed25519 de 15 minutos carregam apenas cofre, plano e limites. A chave privada de assinatura e o segredo HMAC dos códigos são os ativos mais sensíveis do operador: vazá-los permitiria emitir cotas falsas ou validar códigos, mas não decifrar conteúdo. Logs não registram e-mail, IP, tokens ou payloads.

O relay observa IP, horários, identificador do cofre/dispositivo, nomes de dispositivos, quantidade e tamanho de operações e blobs cifrados. Identificadores de entidades e hashes de deduplicação são derivados por HMAC com chave do cofre; payloads e anexos usam AEAD. Credenciais de dispositivo são distintas da chave de conteúdo; o servidor mantém hashes dos tokens e convites expiram. A identidade local de sync recebe o mesmo codec do cofre: sem proteção por senha, essa identidade fica em claro no perfil local.

A revogação bloqueia requisições futuras, mas não apaga cópias existentes e não rotaciona a chave compartilhada. Blobs que nenhum dispositivo declara usar são apagados após o período de retenção do plano. O código de recuperação do espaço junta o identificador do cofre e a chave de conteúdo: quem o tiver e tiver acesso à conta lê o conteúdo. Por isso o app o mostra só sob demanda e pede para guardá-lo como uma senha. Trocar a chave cria um cofre novo e apaga o antigo, e é a resposta a um dispositivo comprometido. A verificação em duas etapas protege a conta (posse de cofres, plano, sessões), não a chave de conteúdo. Um dispositivo pareado é confiável: um cliente malicioso ou defeituoso poderia declarar que não usa nada e, passada a retenção, apagar as cópias do servidor. As cópias locais não são afetadas, e qualquer outro dispositivo que declare uso desfaz a marcação. A cota por conta é recalculada a cada entitlement de 15 minutos; com vários cofres enchendo ao mesmo tempo, o excesso fica limitado a essa janela. O envio de códigos tem limite por e-mail e por IP, e uma prova de trabalho por pedido. Ela encarece o envio em massa, mas não impede totalmente um atacante distribuído de gerar e-mails indesejados para terceiros.

Excluir cofre ou conta apaga operações e objetos. Cotas por conta e limite de dispositivos são aplicados pelo servidor. O operador controla backups, acesso e exclusão do banco. Requer HTTPS via proxy de mesma origem. O cliente web restringe o servidor à mesma origem; sync desktop ainda não é oferecido.

Texto concorrente usa ordenação determinística e preservação da versão perdedora no histórico, sem merge CRDT. Revisão criptográfica externa, rotação de chaves, recuperação de dispositivo e política de retenção/quota são gates anteriores à distribuição pública.

PDFs têm limite de 400 páginas de extração, OCR nas primeiras 40 páginas e limite de texto de 2 milhões de caracteres; rasterização por página limitada a 4 milhões de pixels e dimensão de 4096 px. Isso reduz alocações excessivas, sem substituir isolamento de processo ou garantir limite total de CPU/memória para todo PDF hostil.

## Busca semântica opcional

Desativada por padrão. Ao ativar, o worker carrega modelo e runtime apenas da mesma origem (`allowRemoteModels = false`, CSP `connect-src 'self'`). A integridade dos arquivos é conferida por SHA-256 fixado quando quem hospeda executa `pnpm models:fetch --yes`. Depois disso, a confiança é a mesma do código servido pelo host. Vetores são derivados do conteúdo e por isso ficam apenas na memória do worker: não são gravados, sincronizados nem exportados, e são descartados ao bloquear. O cache do modelo (`semantic-assets-v1`) contém só arquivos públicos do modelo, nunca conteúdo do usuário. No desktop, o modelo só é empacotado se estiver em `apps/web/public/semantic` no momento do build.

O player YouTube é um iframe remoto, carregado somente sob ação explícita, com host fixo em CSP, ID validado e permissões limitadas. Não recebe conteúdo do cofre nem credenciais do app. A reprodução externa informa ao provedor a conexão e o vídeo solicitado. Fechar/bloquear remove o iframe.
