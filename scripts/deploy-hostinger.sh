#!/usr/bin/env bash
set -euo pipefail
umask 077

required=(PANEL_HOSTINGER_HOST PANEL_HOSTINGER_PORT PANEL_HOSTINGER_SSH_KEY PANEL_HOSTINGER_KNOWN_HOSTS)
missing=()
for name in "${required[@]}"; do
    [[ -n ${!name:-} ]] || missing+=("$name")
done
if ((${#missing[@]})); then
    printf '::error::Hostinger-Veröffentlichung blockiert. GitHub Actions Secrets fehlen: %s\n' "${missing[*]}" >&2
    exit 1
fi
if [[ ${GITHUB_ACTIONS:-} != true || ${GITHUB_SERVER_URL:-} != https://github.com ||
      ${GITHUB_REF:-} != refs/heads/main || ! ${GITHUB_EVENT_NAME:-} =~ ^(push|workflow_dispatch)$ ||
      ${PANEL_RELEASE_TARGET:-} != hostinger || ! ${PANEL_DEPLOY_REPOSITORY_ID:-} =~ ^[1-9][0-9]*$ ||
      ${GITHUB_REPOSITORY_ID:-} != "$PANEL_DEPLOY_REPOSITORY_ID" ]]; then
    echo 'Nur aus dem für Hostinger freigeschalteten GitHub-Repository auf main ausführen.' >&2
    exit 1
fi
[[ $PANEL_HOSTINGER_HOST =~ ^[A-Za-z0-9.-]+$ && $PANEL_HOSTINGER_HOST != 217.154.124.239 ]] || { echo 'Unerwartetes Hostinger-Panelziel.' >&2; exit 1; }
[[ $PANEL_HOSTINGER_PORT =~ ^[1-9][0-9]{0,4}$ ]] && ((PANEL_HOSTINGER_PORT<=65535)) || { echo 'Ungültiger SSH-Port.' >&2; exit 1; }
commit=$(git rev-parse HEAD)
[[ $commit =~ ^[a-f0-9]{40}$ && $commit == "${GITHUB_SHA:-}" ]] || { echo 'Workflow und ausgecheckter Commit stimmen nicht überein.' >&2; exit 1; }
[[ -z $(git status --porcelain) ]] || { echo 'Nur einen sauberen Git-Stand veröffentlichen.' >&2; exit 1; }

latest_main() {
    local latest
    latest=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)
    [[ $latest =~ ^[a-f0-9]{40}$ ]] || return 1
    if [[ $latest != "$commit" ]]; then
        echo '::notice::Dieser Commit wurde durch einen neueren Hauptbranch-Stand ersetzt; kein Release ausgeführt.'
        if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
            printf 'Hostinger-Release für `%s` übersprungen: neuerer Hauptbranch vorhanden.\n' "$commit" >> "$GITHUB_STEP_SUMMARY"
        fi
        return 2
    fi
}
if latest_main; then :; else code=$?; [[ $code == 2 ]] && exit 0; exit "$code"; fi

temporary=$(mktemp -d)
trap 'rm -rf -- "$temporary"' EXIT
printf '%s\n' "$PANEL_HOSTINGER_SSH_KEY" > "$temporary/key"
printf '%s\n' "$PANEL_HOSTINGER_KNOWN_HOSTS" > "$temporary/known_hosts"
unset PANEL_HOSTINGER_SSH_KEY PANEL_HOSTINGER_KNOWN_HOSTS
ssh_options=(-i "$temporary/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$temporary/known_hosts" -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=25 -o ConnectionAttempts=3 -o ServerAliveInterval=15 -o ServerAliveCountMax=8 -o LogLevel=ERROR)
destination="white-gloss-ci@$PANEL_HOSTINGER_HOST"
remote() { ssh -p "$PANEL_HOSTINGER_PORT" "${ssh_options[@]}" "$destination" "$@"; }
if ! previous=$(remote panel-status); then
    echo 'Hostinger-Releasehilfe oder CI-Zugang fehlt. Zuerst deploy/install-hostinger-ci.sh auf dem VPS ausführen.' >&2
    exit 1
fi
[[ $previous =~ ^[a-f0-9]{40}$ ]] || { echo 'Aktiver Panel-Commit konnte nicht eindeutig geprüft werden.' >&2; exit 1; }
printf 'Aktiver Panel-Commit vor Veröffentlichung: %s\n' "$previous"

archive="$temporary/white-gloss-panel-$commit.tar.gz"
node scripts/package-ionos.mjs "$archive" > "$temporary/package.json"
archive_hash=$(sha256sum "$archive")
archive_hash=${archive_hash%% *}
if [[ $previous != "$commit" ]]; then
    # Prepare the exact active revision before activation. The server installer
    # takes a private backup and restores its previous link on install failure.
    # The runner checkout is shallow. Fetch rollback objects into an independent
    # repository so that they do not depend on the CI checkout's object alternates.
    rollback_origin=$(git remote get-url origin)
    git init --quiet "$temporary/rollback-tree"
    rollback_fetched=false
    for attempt in 1 2 3; do
        if git -C "$temporary/rollback-tree" fetch --quiet --depth=1 --no-tags "$rollback_origin" "$previous"; then
            rollback_fetched=true
            break
        fi
    done
    [[ $rollback_fetched == true ]] || { echo 'Der frühere Release konnte nicht geladen werden. Keine Umschaltung.' >&2; exit 1; }
    git -C "$temporary/rollback-tree" checkout --quiet --detach FETCH_HEAD
    [[ $(git -C "$temporary/rollback-tree" rev-parse HEAD) == "$previous" ]] || { echo 'Rollback-Arbeitsstand stimmt nicht überein.' >&2; exit 1; }
    rollback_archive="$temporary/white-gloss-panel-$previous.tar.gz"
    (cd "$temporary/rollback-tree" && npm ci --prefer-offline && node scripts/package-ionos.mjs "$rollback_archive")
    rollback_hash=$(sha256sum "$rollback_archive")
    rollback_hash=${rollback_hash%% *}
    # A queued older workflow must not replace a newer main release.
    if latest_main; then :; else code=$?; [[ $code == 2 ]] && exit 0; exit "$code"; fi
    echo 'Starte Installation mit Pflicht-Backup und Prüfung des aktiven Standes.'
    if ! remote panel-publish "$commit" "$archive_hash" "$previous" < "$archive"; then
        # Eine verlorene SSH-Antwort ist keine Freigabe zur zweiten Installation.
        # Der Status wartet auf dieselbe Sperre wie der Installer.
        recovered=$(remote panel-status) || { echo '::error::Installationsstatus nicht feststellbar.' >&2; exit 1; }
        if [[ $recovered == "$previous" ]]; then
            node scripts/verify-live.mjs "$previous" || echo '::error::Vorheriger Stand nicht bestätigt.' >&2
            exit 1
        fi
        [[ $recovered == "$commit" ]] || { echo '::error::Unerwarteter aktiver Stand.' >&2; exit 1; }
    fi
fi
if ! active=$(remote panel-status) || [[ $active != "$commit" ]] || ! node scripts/verify-live.mjs "$commit" dist/client; then
    echo '::error::Hostinger-Liveprüfung fehlgeschlagen.' >&2
    if [[ $previous != "$commit" && $(remote panel-status) == "$commit" ]]; then
        echo "Liveprüfung fehlgeschlagen. Aktiviere den vorherigen Release $previous."
        if remote panel-publish "$previous" "$rollback_hash" "$commit" < "$rollback_archive" &&
            [[ $(remote panel-status) == "$previous" ]] &&
            node scripts/verify-live.mjs "$previous" "$temporary/rollback-tree/dist/client"; then
            echo "Rollback über HTTPS bestätigt: $previous"
        else
            echo '::error::Rollback nicht bestätigt. Administrator muss den aktiven Stand prüfen.' >&2
        fi
    fi
    exit 1
fi
printf 'Hostinger-Panel veröffentlicht und über HTTPS geprüft: %s\n' "$commit"
if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
    printf 'Panel-Commit `%s` auf Hostinger aktiv. HTTPS, Commitheader, Anmeldung, aktive Paneldateien, Dienste und Timer geprüft.\n' "$commit" >> "$GITHUB_STEP_SUMMARY"
fi
