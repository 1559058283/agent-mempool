#!/bin/bash
set -euo pipefail
umask 077
tag=${1:-}
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export GIT_TERMINAL_PROMPT=0
git -c credential.helper= clone --depth 1 --branch "$tag" --single-branch https://github.com/1559058283/agent-mempool.git "$work/src"
cd "$work/src"
[[ "$(node -p 'require("./package.json").version')" == "${tag#v}" ]] || exit 3
bash install.sh --upgrade
