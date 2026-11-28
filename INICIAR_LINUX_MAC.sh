#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
node --version
npm run migrate
if [ ! -f './data/.demo_seeded' ]; then
  DEMO_SEED=1 npm run seed
  touch './data/.demo_seeded'
fi
printf '\nAbra http://127.0.0.1:7777 en este equipo.\n'
npm start
