#!/bin/bash
set -euo pipefail
umask 077
cache="$HOME/.local/share/agent-mempool/sag2-v1/tokenizer"
mkdir -p "$cache"
url=https://openaipublic.blob.core.windows.net/encodings/o200k_base.tiktoken
tmp=$(mktemp "$cache/.download.XXXXXX")
trap 'rm -f "$tmp"' EXIT
curl -fsS --max-time 600 "$url" -o "$tmp"
echo "446a9538cb6c348e3516120d7c08b09f57c36495e2acfffe59a5bf8b0cfb1a2d  $tmp" | shasum -a 256 -c -
mv "$tmp" "$cache/$(printf %s "$url"|shasum|cut -d' ' -f1)"
