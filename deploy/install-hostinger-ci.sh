#!/bin/bash
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $(id -u) == 0 && $(uname -s) == Linux ]] || { echo 'Als root auf dem Hostinger-VPS ausführen.' >&2; exit 1; }
[[ $# == 1 ]] || { echo 'Aufruf: install-hostinger-ci.sh ÖFFENTLICHER_ED25519_SCHLÜSSEL' >&2; exit 1; }

[[ -f /etc/white-gloss-panel/environment ]] || { echo 'Bestehende Panelumgebung fehlt.' >&2; exit 1; }
systemctl is-active --quiet white-gloss-panel.service
systemctl is-active --quiet white-gloss.service
[[ $(docker inspect --format '{{.State.Running}}' white-gloss-edge) == true ]] || { echo 'Caddy-Container white-gloss-edge ist nicht aktiv.' >&2; exit 1; }

# Verify the source before executing it as root. The Python installer separately
# checks each asset, destination and the public key before installing anything.
source_directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
/usr/bin/python3 -I - "$source_directory/install-panel-release-key.py" <<'PY'
from pathlib import Path
import stat, sys
path = Path(sys.argv[1])
for entry in (*reversed(path.parents), path):
    s = entry.lstat()
    if (s.st_uid != 0 or (s.st_mode & 0o022 and not (entry == Path('/tmp') and s.st_mode & stat.S_ISVTX))
            or not (stat.S_ISREG(s.st_mode) if entry == path else stat.S_ISDIR(s.st_mode))):
        sys.exit(f'Unsichere Installationsquelle: {entry}')
PY
exec /usr/bin/python3 -I "$source_directory/install-panel-release-key.py" "$1"
