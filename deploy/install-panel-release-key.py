#!/usr/bin/python3 -I
"""Install the Panel release helper and add its GitHub key to the shared SSH account."""
import base64
import fcntl
import hashlib
import os
from pathlib import Path
import pwd
import re
import stat
import subprocess
import sys
import tempfile

ACCOUNT = "white-gloss-ci"
HOME_DIR = Path("/home/white-gloss-ci")
GATEWAY = Path("/usr/local/libexec/white-gloss-panel-github")
HELPER = Path("/usr/local/sbin/white-gloss-panel-release")
LIB = Path("/usr/local/lib/white-gloss-panel")
CONFIG = Path("/etc/white-gloss-panel")
SUDOERS = Path("/etc/sudoers.d/white-gloss-panel-ci")
KEY_OPTIONS = b'restrict,command="' + bytes(GATEWAY) + b'"'
DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
KEY_LIMIT = 1024 * 1024
OLD_HELPER_SHA256 = "154d8b29c6768edb7c07facf46022a0b55eb9b53e6ba123218f84ffc0ecf001a"
# The first template is preserved in b0dbc715, its successor in d71b4e68.
OLD_CADDY_SHA256 = "6831db3ddf4c697f36690d9f1f4a5b19fe4e4d827e19e0860e188623a03f7dc4"
RELEASE_CADDY_SHA256 = "7dbe44c8310566dbe9364ceaf1fe5b7245cd91c5a4ec05ddb96dc625b69d0107"
ASSETS = ("install-panel.sh", "prepare-environment.mjs", "white-gloss-panel.service",
          "white-gloss-panel-maintenance.service", "white-gloss-panel-maintenance.timer",
          "white-gloss-panel-backup.service", "white-gloss-panel-backup.timer", "white-gloss-panel.caddy")


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def trusted_directory(directory):
    for part in (*reversed(directory.parents), directory):
        status = part.lstat()
        sticky_tmp = part == Path("/tmp") and status.st_mode & stat.S_ISVTX
        check(stat.S_ISDIR(status.st_mode) and status.st_uid == 0 and
              (not status.st_mode & 0o022 or sticky_tmp), f"Unsicheres Verzeichnis: {part}")


def read_asset(path, limit):
    check(path.is_absolute() and ".." not in path.parts, "Ungültiger Dateipfad.")
    trusted_directory(path.parent)
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source:
        status = os.fstat(fd)
        check(stat.S_ISREG(status.st_mode) and status.st_uid == 0 and not status.st_mode & 0o022,
              f"Unsichere Quelldatei: {path}")
        data = source.read(limit + 1)
    check(0 < len(data) <= limit, "Ungültige Quelldateigröße.")
    return data


def public_blob(data):
    found = re.fullmatch(rb"ssh-ed25519[ \t]+([A-Za-z0-9+/]+)(?:[ \t]+[^\x00-\x1f\x7f]*)?\n?", data)
    check(found is not None, "Genau ein öffentlicher Ed25519-Schlüssel ist erforderlich.")
    blob = found[1]
    wire = base64.b64decode(blob, validate=True)
    prefix = b"\0\0\0\x0bssh-ed25519\0\0\0\x20"
    check(wire.startswith(prefix) and len(wire) == len(prefix) + 32 and base64.b64encode(wire) == blob,
          "Ungültiger Ed25519-Schlüssel.")
    subprocess.run(["/usr/bin/ssh-keygen", "-lf", "/dev/stdin"], input=b"ssh-ed25519 " + blob + b"\n",
                   stdout=subprocess.DEVNULL, check=True)
    return blob


def checked_directory(directory, uid, strict=False):
    status = os.fstat(directory)
    check(status.st_uid == uid and not status.st_mode & (0o077 if strict else 0o022),
          "Rechte des CI-Verzeichnisses sind unerwartet.")


def existing_keys(directory, uid):
    try:
        fd = os.open("authorized_keys", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except FileNotFoundError:
        return b"", None
    with os.fdopen(fd, "rb") as source:
        status = os.fstat(fd)
        check(stat.S_ISREG(status.st_mode) and status.st_uid == uid and status.st_nlink == 1 and
              stat.S_IMODE(status.st_mode) == 0o600, "Unsichere authorized_keys.")
        data = source.read(KEY_LIMIT + 1)
        check(len(data) <= KEY_LIMIT, "authorized_keys unerwartet groß.")
        return data, (status.st_dev, status.st_ino, status.st_ctime_ns)


def authorize(directory, uid, blob):
    fcntl.flock(directory, fcntl.LOCK_EX)
    previous, revision = existing_keys(directory, uid)
    # Match OpenSSH's option field, including quoted values with embedded spaces.
    option = rb'(?:[^ \t"\\]|"(?:[^"\\]|\\.)*")+'
    key = re.compile(rb"^[ \t]*(?:(" + option + rb")[ \t]+)?ssh-ed25519[ \t]+([^ \t]+)(?:[ \t]|$)")
    present = False
    for line in previous.splitlines():
        if line.lstrip().startswith(b"#"):
            continue
        entry = key.match(line)
        if entry and entry[2].rstrip(b"=") == blob:
            check(entry[1] == KEY_OPTIONS, "Schlüssel bereits mit anderen Berechtigungen hinterlegt.")
            present = True
    if present:
        return

    new_line = KEY_OPTIONS + b" ssh-ed25519 " + blob + b" github-panel-release\n"
    addition = (b"\n" if previous and not previous.endswith(b"\n") else b"") + new_line
    check(len(previous) + len(addition) <= KEY_LIMIT, "authorized_keys würde das Größenlimit überschreiten.")

    # Use one append rather than replacing the shared inode: an independent
    # add by a website installer that does not take this lock must also survive.
    flags = os.O_WRONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_APPEND
    if revision is None:
        flags |= os.O_CREAT | os.O_EXCL
    fd = os.open("authorized_keys", flags, 0o600, dir_fd=directory)
    try:
        current = os.fstat(fd)
        check(stat.S_ISREG(current.st_mode) and current.st_uid == uid and current.st_nlink == 1
              and stat.S_IMODE(current.st_mode) == 0o600, "Unsichere authorized_keys.")
        identity = (current.st_dev, current.st_ino)
        check(revision is None or (*identity, current.st_ctime_ns) == revision,
              "authorized_keys wurde parallel bearbeitet. Installation erneut starten.")
        check(os.write(fd, addition) == len(addition), "Schlüssel konnte nicht vollständig ergänzt werden.")
        os.fsync(fd)
        linked = os.stat("authorized_keys", dir_fd=directory, follow_symlinks=False)
        check((linked.st_dev, linked.st_ino) == identity, "authorized_keys wurde während des Schreibens ersetzt.")
        os.fsync(directory)
    finally:
        os.close(fd)


def require_safe_target(path, data, mode):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return True
    check(stat.S_ISREG(info.st_mode) and info.st_uid == info.st_gid == 0 and
          info.st_nlink == 1 and stat.S_IMODE(info.st_mode) == mode,
          f"Unsichere vorhandene Installationsdatei: {path}")
    previous = read_asset(path, 256 * 1024)
    if previous == data:
        return False
    previous_sha = hashlib.sha256(previous).hexdigest()
    known_helper = path == HELPER and previous_sha == OLD_HELPER_SHA256
    known_template = (path == LIB / "white-gloss-panel.caddy" and previous_sha in (OLD_CADDY_SHA256, "811233b4eebbcb761c531eebe30b4d9363b1eec16c2b27d1320588d2f77fda3a")
                      and hashlib.sha256(data).hexdigest() == RELEASE_CADDY_SHA256)
    # Nur genau geprüfte Alt- und Neufassungen der privilegierten Helfer zulassen.
    transitions = {
        LIB / "install-panel.sh": ("cca9da8325f2e963530bd268ddc0ca62dfbfbe0415e8386376d02587cf09a75f",
            "591a2d359d569db2d1f765a86419105da5d4df2424a772bfd98a601875e3222c"),
        GATEWAY: ("4d3a36f3d4a78b3782123f3ae78f9228607c4b004c3faf2df99d3fb73d8ce688",
            "a3599a91fa42cc03231dff747c63e9d1edcc071078ce5c11451e090c178246e3"),
        HELPER: ("c86d5ffab4643bff7b522097db2424cae9d7baac73c6df18459e1d1fac4354db",
            "ca343c0553145a4b4d582e79504f5c1e2cb5392e5ca185a6057ab5b98992159a"),
    }
    known_update = transitions.get(path) == (previous_sha, hashlib.sha256(data).hexdigest())
    check(known_helper or known_template or known_update, f"Vorhandene Version nicht erkannt: {path}")
    return True


def install_root_assets(source):
    for directory, mode in ((LIB, 0o755), (GATEWAY.parent, 0o755), (CONFIG, 0o700)):
        trusted_directory(directory.parent)
        try:
            directory.mkdir(mode=mode)
        except FileExistsError:
            pass
        trusted_directory(directory)
    files = {LIB / name: (read_asset(source / name, 256 * 1024), 0o644) for name in ASSETS}
    for path, name, mode in ((HELPER, "panel-release.sh", 0o755),
                             (GATEWAY, "panel-ssh-gateway.py", 0o755),
                             (SUDOERS, "white-gloss-panel-ci.sudoers", 0o440)):
        files[path] = (read_asset(source / name, 256 * 1024), mode)
    files[CONFIG / "release-target"] = (b"hostinger\n", 0o600)
    subprocess.run(["/usr/sbin/visudo", "-cf", source / "white-gloss-panel-ci.sudoers"], check=True)
    writes = []
    for path, (data, mode) in files.items():
        trusted_directory(path.parent)
        if require_safe_target(path, data, mode):
            writes.append((path, data, mode))
    for path, data, mode in writes:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".wg-panel-", delete=False) as tmp:
            try:
                tmp.write(data)
                tmp.flush()
                os.fchown(tmp.fileno(), 0, 0)
                os.fchmod(tmp.fileno(), mode)
                os.fsync(tmp.fileno())
                os.replace(tmp.name, path)
            finally:
                Path(tmp.name).unlink(missing_ok=True)


def main():
    check(os.geteuid() == 0 and len(sys.argv) == 2, "Root und ein öffentlicher Panel-Schlüssel erforderlich.")
    source = Path(__file__).absolute().parent
    blob = public_blob(read_asset(Path(sys.argv[1]).absolute(), 8192))
    trusted_directory(HOME_DIR.parent)
    try:
        account = pwd.getpwnam(ACCOUNT)
    except KeyError:
        check(not os.path.lexists(HOME_DIR), "Unerwartetes bestehendes CI-Home ohne Konto.")
        subprocess.run(["/usr/sbin/useradd", "--create-home", "--shell", "/bin/bash", ACCOUNT], check=True)
        account = pwd.getpwnam(ACCOUNT)
    check(account.pw_dir == str(HOME_DIR) and min(account.pw_uid, account.pw_gid) > 0,
          "Unerwartetes CI-Konto.")
    os.umask(0o022)
    install_root_assets(source)
    status = subprocess.check_output([HELPER, "status"], cwd="/")
    check(re.fullmatch(rb"[0-9a-f]{40}\n", status), "Aktiver Panelcommit konnte nicht bestätigt werden.")

    # Access user-controlled paths only with the permissions of the release account.
    os.chdir("/")
    os.setgroups([])
    os.setgid(account.pw_gid)
    os.setuid(account.pw_uid)
    os.umask(0o077)
    check(os.access(GATEWAY, os.X_OK), "CI-Konto kann den Gateway nicht ausführen.")
    home = os.open(HOME_DIR, DIRECTORY)
    try:
        checked_directory(home, account.pw_uid)
        try:
            os.mkdir(".ssh", 0o700, dir_fd=home)
        except FileExistsError:
            pass
        directory = os.open(".ssh", DIRECTORY, dir_fd=home)
        try:
            checked_directory(directory, account.pw_uid, strict=True)
            authorize(directory, account.pw_uid, blob)
        finally:
            os.close(directory)
    finally:
        os.close(home)
    print("GitHub-Panel-Schlüssel eingerichtet. Aktiver Panelcommit:", status.decode().strip())


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
