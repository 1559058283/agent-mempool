#!/bin/bash
set -euo pipefail
umask 077
bin=$(cd "$(dirname "$0")" && pwd)
res="$bin/../Resources"
export MEMPOOL_NODE=$(cat "$res/node-path")
[[ -x "$MEMPOOL_NODE" ]] || { echo 'Node.js 路径已变化，请重新安装。' >&2; exit 1; }
export PATH="$(dirname "$MEMPOOL_NODE"):$PATH"
export MEMPOOL_HOME="$HOME/.agent-mempool-community" MEMPOOL_CLI="$res/dist/cli.js"
export MEMPOOL_COLLAB=0 MEMPOOL_MUSE=0 MEMPOOL_XERJ_SYNC=0 MEMPOOL_ENABLE_LLM=0 MEMPOOL_LOCAL_SEARCH_ONLY=1
unset MEMPOOL_A2A_MODEL MEMPOOL_A2A_PROVIDER MEMPOOL_JEV_CLOUD
plugins="$MEMPOOL_HOME/plugins"
if [[ -f "$plugins" && ! -L "$plugins" ]]; then
  while IFS= read -r feature || [[ -n "$feature" ]]; do
    case "$feature" in
      collaboration) export MEMPOOL_COLLAB=1 ;;
      muse) export MEMPOOL_MUSE=1 ;;
      search) export MEMPOOL_LOCAL_SEARCH_ONLY=0 ;;
      xerj-sync) export MEMPOOL_XERJ_SYNC=1 ;;
      llm) export MEMPOOL_ENABLE_LLM=1 ;;
    esac
  done < "$plugins"
fi
if [[ ${1:-} == --cli ]]; then shift; exec "$MEMPOOL_NODE" "$MEMPOOL_CLI" "$@"; fi
exec "$bin/MempoolPopover" --hud
