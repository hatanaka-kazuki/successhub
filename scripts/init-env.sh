#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -e .env ] || [ -L .env ]; then
  echo '.env は作成済みです。既存の値を保持します。'
  exit 0
fi
umask 077
db=$(openssl rand -hex 24)
demo=$(openssl rand -hex 20)
set -C
printf 'POSTGRES_PASSWORD=%s\nDEMO_PASSWORD=%s\nSEED_DATE=\nAPP_ORIGIN=\n' "$db" "$demo" > .env
echo '.env を作成しました。ログイン時は DEMO_PASSWORD を使用してください。'
