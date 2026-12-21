#!/bin/bash
set -euo pipefail
umask 077
# Finder launches do not inherit the system proxy. Respect explicit shell routing.
if [[ -z ${HTTPS_PROXY:-}${https_proxy:-}${ALL_PROXY:-}${all_proxy:-} && -x /usr/sbin/scutil ]]; then
  proxy=$(/usr/sbin/scutil --proxy 2>/dev/null | awk '
    $1=="HTTPSEnable"{on=$3} $1=="HTTPSProxy"{host=$3} $1=="HTTPSPort"{port=$3}
    END{if(on==1 && (host=="127.0.0.1"||host=="localhost") && port~/^[0-9]+$/ && port>0 && port<=65535) print "http://127.0.0.1:" port}' || true)
  if [[ -n $proxy ]]; then export HTTPS_PROXY="$proxy"; fi
fi
tag=${1:-}
repo=1559058283/agent-mempool
version='^v[0-9]+\.[0-9]+\.[0-9]+$'
if [[ $tag == --check ]]; then
  # Read GitHub's canonical release redirect without fetching HTML or consuming REST quota.
  url="https://github.com/$repo/releases"
  status=0
  redirect=$(curl -q -sSI --connect-timeout 4 --max-time 8 -o /dev/null -w '%{http_code} %{redirect_url}' "$url/latest") || status=$?
  location=${redirect#* }
  candidate=${location#"$url/tag/"}
  if [[ $status == 0 && $redirect == 30[1278]\ * && $location == "$url/tag/$candidate" && $candidate =~ $version ]]; then
    echo "$candidate"
    exit 0
  fi
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  code=$(curl -q -sS --connect-timeout 4 --max-time 8 -D "$tmp/headers" -o "$tmp/latest" -w '%{http_code}' "https://api.github.com/repos/$repo/releases/latest") || {
    case $? in 6) exit 16;; 28) exit 17;; *) exit 18;; esac
  }
  if [[ $code == 429 ]] || { [[ $code == 403 ]] && grep -Eiq '^x-ratelimit-remaining:[[:space:]]*0[[:space:]]*$' "$tmp/headers"; }; then
    # A release manifest is independent of the anonymous API quota.
    if curl -q -fsS --connect-timeout 4 --max-time 8 -o "$tmp/version" "https://raw.githubusercontent.com/$repo/main/release.txt" >/dev/null; then
      candidate=$(head -1 "$tmp/version" 2>/dev/null || true)
      if [[ $candidate =~ $version ]]; then echo "$candidate";exit 0;fi
    fi
    awk 'tolower($1)=="x-ratelimit-reset:" {print int($2);exit}' "$tmp/headers"
    exit 19
  fi
  [[ $code != 403 ]] || exit 20
  [[ $code == 200 ]] || exit 18
  candidate=$(node -e 'const r=JSON.parse(require("fs").readFileSync(0)); if(r.draft||r.prerelease||typeof r.tag_name!=="string")process.exit(1);console.log(r.tag_name)' < "$tmp/latest") || exit 21
  [[ $candidate =~ $version ]] || exit 21
  echo "$candidate"
  exit 0
fi
[[ "$tag" =~ $version ]] || exit 2
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export GIT_TERMINAL_PROMPT=0
if curl -q -fsS --connect-timeout 8 --max-time 100 -o "$work/source.tgz" "https://codeload.github.com/$repo/tar.gz/refs/tags/$tag" &&
   tar -xzf "$work/source.tgz" -C "$work" && [[ -d "$work/agent-mempool-${tag#v}" ]]; then
  cd "$work/agent-mempool-${tag#v}"
else
  git -c credential.helper= -c http.lowSpeedLimit=10 -c http.lowSpeedTime=30 clone --depth 1 --branch "$tag" --single-branch "https://github.com/$repo.git" "$work/src" || exit 22
  cd "$work/src"
fi
[[ "$(node -p 'require("./package.json").version')" == "${tag#v}" ]] || exit 3
bash install.sh --upgrade
