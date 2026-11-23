#!/usr/bin/python3 -I
"""Fixed SSH protocol for the dedicated GitHub panel deployment key."""

import contextlib
import fcntl
import hashlib
import os
from pathlib import Path
import pwd
import re
import signal
import stat
import subprocess
import sys

ACCOUNT = "white-gloss-ci"
HOME = Path("/home/white-gloss-ci")
HELPER = "/usr/local/sbin/white-gloss-panel-release"
COMMIT = r"[0-9a-f]{40}"
DIGEST = r"[0-9a-f]{64}"
PENDING = ".github-panel-publish.partial"
# The independent installer bounds the uncompressed archive at 100 MiB.
MAX_ARCHIVE = 110 * 1024 * 1024


def refuse(reason):
    raise ValueError(reason)


def call_helper(*args):
    subprocess.run(["/usr/bin/sudo", "-n", "--", HELPER, *args], check=True,
                   stdin=subprocess.DEVNULL, env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C"})


@contextlib.contextmanager
def upload_directory(home):
    fd = os.open(home, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if info.st_uid != os.geteuid() or info.st_mode & 0o022:
            refuse("Unsicheres CI-Verzeichnis.")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield fd
    finally:
        os.close(fd)


def leftover(fd):
    try:
        info = os.stat(PENDING, dir_fd=fd, follow_symlinks=False)
    except FileNotFoundError:
        return
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
        refuse("Unerwartete temporäre Panel-Datei.")
    # A killed run may have published a second hard link just before activation.
    # Remove only a panel archive that still points to this specific temporary inode.
    if info.st_nlink > 1:
        for name in os.listdir(fd):
            if re.fullmatch(f"white-gloss-panel-({COMMIT})\\.tar\\.gz", name):
                other = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if os.path.samestat(info, other):
                    os.unlink(name, dir_fd=fd)
    os.unlink(PENDING, dir_fd=fd)


def receive(source, destination, expected):
    digest = hashlib.sha256()
    total = 0
    while chunk := source.read(128 * 1024):
        total += len(chunk)
        if total > MAX_ARCHIVE:
            refuse("Panel-Archiv zu groß.")
        digest.update(chunk)
        destination.write(chunk)
    if total == 0 or digest.hexdigest() != expected:
        refuse("Prüfsumme des Panel-Archivs stimmt nicht.")


def dispatch(command, source, home=HOME, helper=call_helper, upload_timeout=0):
    if command == "panel-status":
        return helper("status")
    match = re.fullmatch(f"panel-publish ({COMMIT}) ({DIGEST}) ({COMMIT})", command)
    if not match or match[1] == match[3]:
        refuse("Unbekannter Panel-Releaseauftrag.")
    revision, digest, previous = match.groups()
    archive = f"white-gloss-panel-{revision}.tar.gz"
    with upload_directory(home) as fd:
        leftover(fd)
        stage = os.open(PENDING, os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_WRONLY, 0o600, dir_fd=fd)
        try:
            with os.fdopen(stage, "wb") as target:
                if upload_timeout:
                    signal.alarm(upload_timeout)
                try:
                    receive(source, target, digest)
                finally:
                    if upload_timeout:
                        signal.alarm(0)
                target.flush()
                os.fsync(target.fileno())
            # Keep the temporary link until the root helper finishes. A competing
            # upload from an old CI configuration is never overwritten or removed.
            os.link(PENDING, archive, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
            helper("install-if-current", previous, str(home / archive), digest, revision)
        finally:
            leftover(fd)


def timeout(_signal, _frame):
    refuse("Zeitlimit für Panel-Upload überschritten.")


if __name__ == "__main__":
    try:
        if len(sys.argv) != 1 or os.geteuid() != pwd.getpwnam(ACCOUNT).pw_uid:
            refuse("Unerwarteter Aufruf des Panel-Gateways.")
        command = os.environ.get("SSH_ORIGINAL_COMMAND", "")
        signal.signal(signal.SIGALRM, timeout)
        os.umask(0o077)
        dispatch(command, sys.stdin.buffer, upload_timeout=300)
    except (ValueError, OSError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Panel-Gateway: {error}")
