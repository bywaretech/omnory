# Security policy

## Reporting a vulnerability

Do not open public issues for security problems. Report them privately through [GitHub private vulnerability reporting](https://github.com/bywaretech/omnory/security/advisories/new), with steps to reproduce, impact and the affected version.

We acknowledge reports within 3 business days and agree on a fix timeline and coordinated disclosure with you. Reports in English, Portuguese or Spanish are welcome.

## Supported versions

Only the latest release and the `main` branch receive security fixes.

## Scope

Vault and backup encryption, end-to-end encrypted sync and the relay, account authentication (email codes, TOTP, passkeys), CSP and Trusted Types, sanitization of pasted or imported content, desktop IPC, file processing (backups, images, PDF, OCR) and data loss.

## Guarantees and limits

See [docs/threat-model.md](docs/threat-model.md). The cryptographic design uses audited libraries but has **not** had an external review yet. Omnory does not protect against a compromised device, malicious browser extensions or screen capture.

## Project practices

- No telemetry, analytics or network requests in local mode.
- Dependencies are pinned by the lockfile, with `minimumReleaseAge` and install scripts denied by default; inventory in [docs/third-party.md](docs/third-party.md).
- Lint forbids `eval`, `new Function`, `innerHTML` and `dangerouslySetInnerHTML`.
- Logs never include user content, emails, IPs or tokens.
