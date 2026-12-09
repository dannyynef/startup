#!/bin/bash
set -euo pipefail

key=''
hostname=''
service=''
package_only=false

usage() {
    printf 'Usage: %s -k <pem key file> -h <hostname> -s <simon|startup>\n' "$0"
    printf '       %s -n  (build the local package only; no SSH or deployment)\n' "$0"
}

while getopts ':k:h:s:n' flag; do
    case "$flag" in
        k) key=$OPTARG ;;
        h) hostname=$OPTARG ;;
        s) service=$OPTARG ;;
        n) package_only=true ;;
        *) usage; exit 1 ;;
    esac
done

if ! "$package_only"; then
    if [[ -z "$key" || -z "$hostname" || ! -r "$key" ]]; then
        usage
        printf 'Provide a readable PEM key and a hostname.\n' >&2
        exit 1
    fi
    case "$service" in
        simon|startup) ;;
        *) usage; exit 1 ;;
    esac
fi

cd "$(dirname "$0")"
if [[ ! -r service/dbConfig.json ]]; then
    printf 'Missing service/dbConfig.json. Add your private Atlas configuration first.\n' >&2
    exit 1
fi

# A failed build or copy must stop before any production files are touched.
if ! "$package_only"; then
    npm ci
fi
npm run build
rm -rf build
mkdir -p build/service
cp -R dist build/service/public
cp service/*.js service/*.mjs service/*.json build/service/
mkdir -p build/shared
cp shared/gameRules.mjs build/shared/
cp service/package*.json build/
printf "require('./service/index.js');\n" > build/index.js

if "$package_only"; then
    printf 'Local package ready in build/. No remote commands were run.\n'
    exit 0
fi

printf 'Deploying %s to %s\n' "$service" "$hostname"
ssh -i "$key" "ubuntu@$hostname" << ENDSSH
set -e
rm -rf services/${service}
mkdir -p services/${service}
ENDSSH
scp -r -i "$key" build/* "ubuntu@$hostname:services/$service"
ssh -i "$key" "ubuntu@$hostname" << ENDSSH
set -e
cd services/${service}
npm ci --omit=dev
pm2 restart ${service} --update-env
ENDSSH

rm -rf build dist
