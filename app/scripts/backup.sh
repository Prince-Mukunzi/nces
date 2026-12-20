#!/bin/sh
set -eu
: "${DATABASE_URL:?Set DATABASE_URL}"
folder="${BACKUP_DIR:-./backups}"
keep="${BACKUP_KEEP:-14}"
umask 077
mkdir -p "$folder"
file="$folder/church-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --file="$file.part" "$DATABASE_URL"
pg_restore --list "$file.part" > /dev/null
mv "$file.part" "$file"
ls -1t "$folder"/church-*.dump | tail -n "+$((keep + 1))" | while read -r old; do rm -- "$old"; done
echo "$file"
