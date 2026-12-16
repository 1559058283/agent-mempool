#!/bin/bash
# Optional, separate from npm install. Requires uv, Python 3.11+ with SQLite extensions and a C compiler.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
base="$HOME/.local/share/agent-mempool/sag2-v1"
rev=bb7f82751ba1576219f9d9ebd021128603d130c3
if [[ -e "$base" ]]; then echo "Already exists: $base" >&2; exit 1; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
mkdir native
while read -r sha name; do
  source="sag2/scripts/$name"
  if [[ "$name" == LICENSE ]]; then source=LICENSE; fi
  curl --fail --silent --show-error --max-time 90 "https://api.github.com/repos/Zleap-AI/SAG-Benchmark/contents/$source?ref=$rev" |
    python3 -c 'import base64,json,sys; sys.stdout.buffer.write(base64.b64decode(json.load(sys.stdin)["content"]))' > "$name"
done < "$here/checksums.txt"
shasum -a 256 -c "$here/checksums.txt"
mkdir -p "$base/scripts"
mv native *.py "$base/scripts/"
mv LICENSE "$base/"
uv venv --python "$(command -v python3)" "$base/venv"
uv pip install --python "$base/venv/bin/python" aiohttp jieba==0.42.1 pyuca==1.2 regex tiktoken setuptools
echo '{"query":"Alpha","top":1,"documents":[{"title":"alpha","text":"Alpha example."}]}' |
  "$base/venv/bin/python" -I "$here/search.py"
