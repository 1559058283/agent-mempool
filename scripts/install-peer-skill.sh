#!/bin/bash
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)/skills/mempool-peer"
test -f "$src/SKILL.md"
for dir in "${CODEX_HOME:-$HOME/.codex}/skills" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills"; do
  mkdir -p "$dir"
  to="$dir/mempool-peer"
  if [[ -L "$to" && "$(readlink "$to")" == "$src" ]]; then continue; fi
  if [[ -e "$to" || -L "$to" ]]; then echo "保留已有 Skill $to"; continue; fi
  ln -s "$src" "$to"
  echo "已安装 $to"
done
