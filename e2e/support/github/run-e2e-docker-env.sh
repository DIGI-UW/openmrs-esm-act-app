#!/usr/bin/env bash
# Starts the ACT distro's seeded stack with this checkout's build of the ACT app in place of the one the distro ships.
# Run `yarn build` first: the packed app carries dist/ as it stands.
#
# Usage, from the repo root: e2e/support/github/run-e2e-docker-env.sh <checkout of DIGI-UW/openmrs-distro-referenceapplication>
set -euo pipefail

ACT_DISTRO_DIR=$(cd -- "$1" && pwd)
export ACT_DISTRO_DIR

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
working_dir=$(mktemp -d "${TMPDIR:-/tmp/}act-e2e-frontend.XXXXXXXXXX")

yarn pack -o "$working_dir/act-app.tgz" > /dev/null

app=$(node -p "require('./package.json').name")
jq -n --arg app "$app" '{frontendModules: {($app): "/app/act-app.tgz"}}' > "$working_dir/spa-assemble-config.json"

cp "$script_dir/Dockerfile" "$script_dir/docker-compose.yml" "$working_dir/"

cd "$working_dir"
docker compose build --build-arg CACHE_BUST="$(date +%s)" frontend
docker compose up -d
