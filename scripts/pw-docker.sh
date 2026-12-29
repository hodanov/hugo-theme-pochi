#!/usr/bin/env bash
# Run the snapshot suites (VRT / a11y) inside the official Playwright Docker
# image so baselines never depend on the host OS, fonts or GPU.
#
# Usage: scripts/pw-docker.sh [playwright test args...]
#   e.g. scripts/pw-docker.sh --project=vrt --update-snapshots=changed
#
# - The image tag follows the @playwright/test version in pnpm-lock.yaml,
#   so a Dependabot bump moves the browser and the image together.
# - linux/amd64 is forced everywhere (Docker Desktop on Apple silicon runs it
#   via Rosetta) so local baselines match the CI runner pixel for pixel.
# - Container node_modules live in a named volume; the host's (macOS) copy is
#   never used. Tests run with --network none.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

# importers -> '@playwright/test' -> version: 1.x.y (drop any peer suffix).
pw_version=$(awk '/^ +.@playwright\/test.:$/ {f=1; next} f && /version:/ {sub(/.*version: */, ""); sub(/\(.*/, ""); print; exit}' pnpm-lock.yaml)
# The same pnpm as the host (mise.toml). The image's Node has no corepack and
# the host's pnpm is a native macOS binary, so the container gets pnpm from
# the registry with the image's bundled npm: this one exact version, no
# install scripts, kept in a volume. Every dependency still comes from pnpm
# with the frozen lockfile.
pnpm_version=$(awk -F'"' '/^pnpm *=/ {print $2}' mise.toml)
if [ -z "$pw_version" ] || [ -z "$pnpm_version" ]; then
	echo "pw-docker: could not read the Playwright or pnpm version" >&2
	exit 1
fi
image="mcr.microsoft.com/playwright:v${pw_version}-noble"

bash scripts/build-site.sh .snapshot/site --minify --baseURL http://127.0.0.1:4173/

common=(
	--rm --init --ipc=host --platform linux/amd64
	-v "$root":/work -w /work
	-v pochi-pw-node-modules:/work/node_modules
)

install=(
	-v pochi-pw-pnpm-store:/pnpm-store -v pochi-pw-pnpm:/pnpm
	-e PNPM_VERSION="$pnpm_version"
)
# Behind a proxy with its own CA (Claude Code on the web), the host names that
# CA in NODE_EXTRA_CA_CERTS: the install in the container has to trust it too.
if [ -f "${NODE_EXTRA_CA_CERTS:-}" ]; then
	install+=(-v "$NODE_EXTRA_CA_CERTS":/extra-ca.crt:ro -e NODE_EXTRA_CA_CERTS=/extra-ca.crt)
fi

# Install (or refresh) container dependencies only when the lockfile changes.
docker run "${common[@]}" "${install[@]}" "$image" bash -c '
	set -eu
	pnpm="/pnpm/$PNPM_VERSION/node_modules/.bin/pnpm"
	if [ ! -x "$pnpm" ]; then
		npm install --prefix "/pnpm/$PNPM_VERSION" --ignore-scripts --no-audit --no-fund "pnpm@$PNPM_VERSION"
	fi
	sha=$(sha256sum pnpm-lock.yaml | cut -d" " -f1)
	if [ "$(cat node_modules/.lock-sha 2>/dev/null || true)" != "$sha" ]; then
		"$pnpm" install --frozen-lockfile --ignore-scripts --store-dir /pnpm-store
		echo "$sha" > node_modules/.lock-sha
	fi
'

docker run "${common[@]}" --network none \
	-e CI -e A11Y_UPDATE -e POCHI_PW_DOCKER=1 \
	"$image" node_modules/.bin/playwright test -c playwright.snapshot.config.js "$@"
