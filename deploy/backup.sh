#!/bin/sh
set -eu
: "${BACKUP_RETENTION_DAYS:=14}"
: "${BACKUP_INTERVAL_SECONDS:=86400}"
mkdir -p /backups
while true; do
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  target="/backups/omnory-$stamp.dump"
  if pg_dump --format=custom --no-owner --file="$target.part" "$DATABASE_URL"; then
    mv "$target.part" "$target"
    pg_restore --list "$target" > /dev/null
    echo "backup ok: $target ($(du -h "$target" | cut -f1))"
  else
    rm -f "$target.part"
    echo "backup FAILED at $stamp" >&2
  fi
  find /backups -name 'omnory-*.dump' -mtime "+$BACKUP_RETENTION_DAYS" -delete
  sleep "$BACKUP_INTERVAL_SECONDS"
done
