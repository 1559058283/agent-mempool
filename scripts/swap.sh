# Invoked only after the staged CLI and bundle have passed their checks.
swap_app() (
  set -eu
  app=$1
  stage=$2
  lock="$(dirname "$app")/.mempool-update.lock"
  mkdir "$lock" || exit 1
  trap 'rmdir "$lock" || true' EXIT
  [[ -d "$app" && ! -L "$app" && -d "$stage" && ! -L "$stage" ]] || exit 1
  [[ "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" == org.mempool.community ]] || exit 1
  backup=$(mktemp -d "$(dirname "$app")/.mempool-previous.XXXXXXXX")
  moved=0
  rollback() {
    if [[ $moved == 1 && -d "$backup/previous" ]]; then
      if [[ -e "$app" ]]; then mv "$app" "$stage" || return 1; fi
      mv "$backup/previous" "$app"
    fi
    rmdir "$lock" || true
  }
  trap rollback EXIT
  trap 'exit 1' INT TERM HUP
  moved=1
  mv "$app" "$backup/previous"
  mv "$stage" "$app"
  start_checked "$app"
  moved=0
  echo "旧版备份保留在 $backup/previous"
)
start_checked() {
  local executable="$1/Contents/MacOS/MempoolPopover" before pid
  before=$(pgrep -x MempoolPopover || true)
  open -n "$1" || return 1
  for ((attempt=0; attempt<30; attempt++)); do
    sleep 1
    for pid in $(pgrep -x MempoolPopover || true); do
      if grep -qx "$pid" <<< "$before"; then continue; fi
      if [[ "$(ps -p "$pid" -o comm=)" == "$executable" ]]; then
        sleep 3
        kill -0 "$pid" 2>/dev/null && return 0
      fi
    done
  done
  return 1
}
