#!/usr/bin/env bash
# Deploys the relay. Settings that are yours alone, such as a custom domain or
# turning off the workers.dev address, go in deploy.local.toml next to this
# file, which git ignores. For example:
#
#   workers_dev = false
#   routes = [{ pattern = "taste.example.com", custom_domain = true }]
#
# Those lines come before wrangler.toml in the config that is deployed.
set -euo pipefail
cd "$(dirname "$0")"
if [ -f deploy.local.toml ]; then
  trap 'rm -f .deploy.toml' EXIT
  { cat deploy.local.toml; echo; cat wrangler.toml; } > .deploy.toml
  npx wrangler deploy -c .deploy.toml "$@"
else
  npx wrangler deploy "$@"
fi
