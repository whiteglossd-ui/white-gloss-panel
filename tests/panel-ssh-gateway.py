import hashlib
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

path = Path(__file__).resolve().parents[1] / "deploy/panel-ssh-gateway.py"
spec = importlib.util.spec_from_file_location("panel_gateway", path)
gateway = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gateway)


class PanelGatewayTests(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        self.home = Path(fixture.name)
        self.calls = []
        self.data = b"synthetic compressed panel release"
        self.sha = hashlib.sha256(self.data).hexdigest()
        self.commit = "a" * 40
        self.previous = "f" * 40
        self.file = self.home / f"white-gloss-panel-{self.commit}.tar.gz"
        self.command = f"panel-publish {self.commit} {self.sha} {self.previous}"

    def dispatch(self, command, helper=None):
        gateway.dispatch(command, io.BytesIO(self.data), self.home, helper or (lambda *args: self.calls.append(args)))

    def test_status_has_no_upload_side_effects(self):
        self.dispatch("panel-status")
        self.assertEqual(self.calls, [("status",)])
        self.assertEqual(list(self.home.iterdir()), [])

    def test_publish_checks_and_streams_only_panel_archive(self):
        def install(*args):
            self.calls.append(args)
            self.assertEqual(self.file.read_bytes(), self.data)
            self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        self.dispatch(self.command, install)
        self.assertEqual(self.calls, [("install-if-current", self.previous, str(self.file), self.sha, self.commit)])
        self.assertEqual(list(self.home.iterdir()), [])
        self.dispatch(self.command, install)
        self.assertEqual(len(self.calls), 2)

    def test_other_commands_never_get_to_helper(self):
        for command in ("", "whoami", "sftp", "panel-status\n", "panel-status; ls", self.command.replace(self.commit, "../x"),
                        self.command + " x", self.command.replace(self.previous, self.commit)):
            with self.assertRaises(ValueError):
                self.dispatch(command)
        self.assertEqual(self.calls, [])

    def test_bad_file_and_oversize_clean_up_without_calling_installer(self):
        with self.assertRaisesRegex(ValueError, "Prüfsumme"):
            self.dispatch(self.command.replace(self.sha, "0"*64))
        with patch.object(gateway, "MAX_ARCHIVE", 4), self.assertRaisesRegex(ValueError, "groß"):
            self.dispatch(self.command)
        self.assertEqual(self.calls, [])
        self.assertEqual(list(self.home.iterdir()), [])

    def test_pending_recovery_only_removes_the_links_for_an_interrupted_panel_upload(self):
        pending = self.home / gateway.PENDING
        pending.write_bytes(b"old")
        pending.chmod(0o600)
        os.link(pending, self.file)
        website = self.home / "other-project.tgz"
        website.write_bytes(b"untouched")
        self.dispatch(self.command)
        self.assertEqual(list(self.home.iterdir()), [website])
        self.assertEqual(website.read_bytes(), b"untouched")

    def test_existing_archive_symlink_and_legacy_upload_survive(self):
        other = self.home / "website"
        other.write_bytes(b"untouched")
        self.file.symlink_to(other)
        with self.assertRaises(FileExistsError):
            self.dispatch(self.command)
        self.assertTrue(self.file.is_symlink())
        self.file.unlink()
        self.file.write_bytes(b"legacy upload")
        with self.assertRaises(FileExistsError):
            self.dispatch(self.command)
        self.assertEqual(self.file.read_bytes(), b"legacy upload")
        self.assertEqual(other.read_bytes(), b"untouched")
        self.assertEqual(self.calls, [])

    def test_unexpected_partial_or_home_is_refused_before_activation(self):
        existing = self.home / "website"
        existing.write_bytes(b"untouched")
        (self.home / gateway.PENDING).symlink_to(existing)
        with self.assertRaises(ValueError):
            self.dispatch(self.command)
        self.assertEqual(existing.read_bytes(), b"untouched")
        self.home.chmod(0o777)
        with self.assertRaisesRegex(ValueError, "CI-Verzeichnis"):
            self.dispatch(self.command)
        self.assertEqual(self.calls, [])

    def test_installer_failure_releases_temporary_upload(self):
        def fail(*args):
            raise subprocess.CalledProcessError(1, ["synthetic"])
        with self.assertRaises(subprocess.CalledProcessError):
            self.dispatch(self.command, fail)
        self.assertEqual(list(self.home.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
