import base64
import concurrent.futures
import importlib.util
import os
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import Mock, patch


source = Path(__file__).resolve().parents[1] / "deploy/install-panel-release-key.py"
spec = importlib.util.spec_from_file_location("panel_release_key", source)
keys = importlib.util.module_from_spec(spec)
spec.loader.exec_module(keys)


def blob(byte):
    return base64.b64encode(b"\0\0\0\x0bssh-ed25519\0\0\0\x20" + bytes([byte]) * 32)


class KeyInstallationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.keyfile = self.directory / "authorized_keys"

    def authorize(self, key):
        descriptor = os.open(self.directory, keys.DIRECTORY)
        try:
            keys.authorize(descriptor, os.getuid(), key)
        finally:
            os.close(descriptor)

    def write_keys(self, data):
        self.keyfile.write_bytes(data)
        self.keyfile.chmod(0o600)

    def test_independent_keys_preserved_and_retries_idempotent(self):
        previous = b'# Bestand\nrestrict,command="/usr/local/libexec/white-gloss-gitlab-release" ssh-ed25519 ' + blob(1) + b' Website'
        self.write_keys(previous)
        self.authorize(blob(2))
        after = self.keyfile.read_bytes()
        self.assertEqual(after, previous + b'\n' + keys.KEY_OPTIONS + b' ssh-ed25519 ' + blob(2) + b' github-panel-release\n')
        inode = self.keyfile.stat().st_ino
        self.authorize(blob(2))
        self.assertEqual(after, self.keyfile.read_bytes())
        self.assertEqual(inode, self.keyfile.stat().st_ino)
        self.assertEqual(stat.S_IMODE(self.keyfile.stat().st_mode), 0o600)

    def test_refuses_same_key_with_other_permissions(self):
        for options in (b'', b'command="other cmd",restrict ', b'from="192.0.2.1" '):
            with self.subTest(options=options):
                data = options + b'ssh-ed25519 ' + blob(2) + b' original\n'
                self.write_keys(data)
                with self.assertRaises(ValueError):
                    self.authorize(blob(2))
                self.assertEqual(self.keyfile.read_bytes(), data)

    def test_unsafe_link_and_writable_targets_untouched(self):
        other = self.directory / "target"
        other.write_bytes(b"original")
        self.keyfile.symlink_to(other)
        with self.assertRaises(OSError):
            self.authorize(blob(2))
        self.keyfile.unlink()
        os.link(other, self.keyfile)
        self.keyfile.chmod(0o600)
        with self.assertRaises(ValueError):
            self.authorize(blob(2))
        self.keyfile.unlink()
        self.write_keys(b"old")
        self.keyfile.chmod(0o666)
        with self.assertRaises(ValueError):
            self.authorize(blob(2))
        self.assertEqual(other.read_bytes(), b"original")

    def test_parallel_bindings_serialize_without_losing_either_key(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(self.authorize, [blob(3), blob(4)]))
        data = self.keyfile.read_bytes()
        for key in (blob(3), blob(4)):
            self.assertEqual(data.count(key), 1)

    def test_public_key_requires_plain_single_ed25519(self):
        valid = b"ssh-ed25519 " + blob(3)
        self.assertEqual(keys.public_blob(valid + b" public test\n"), blob(3))
        for bad in (b"restrict " + valid, valid + b"\n" + valid, b"ssh-ed25519 aa", b"ssh-rsa " + blob(3)):
            with self.assertRaises(ValueError):
                keys.public_blob(bad)

    def test_existing_root_assets_accept_matching_or_known_panel_helper_only(self):
        # Exercise compatibility selection without changing the sandbox's system files.
        path = Mock()
        path.lstat.return_value = Mock(st_mode=0o100755, st_uid=0, st_gid=0, st_nlink=1)
        import hashlib
        with patch.object(keys, "HELPER", path), patch.object(keys, "OLD_HELPER_SHA256", hashlib.sha256(b"old helper").hexdigest()):
            with patch.object(keys, "read_asset", return_value=b"current"):
                self.assertFalse(keys.require_safe_target(path, b"current", 0o755))
            with patch.object(keys, "read_asset", return_value=b"old helper"):
                self.assertTrue(keys.require_safe_target(path, b"current", 0o755))
            with patch.object(keys, "read_asset", return_value=b"unknown"):
                with self.assertRaises(ValueError):
                    keys.require_safe_target(path, b"current", 0o755)

    def test_only_recorded_caddy_template_transition_can_replace_an_existing_file(self):
        current = (source.parent / "white-gloss-panel.caddy").read_bytes()
        self.assertEqual(current.count(b"max_size 100MB"), 1)
        prior = current.replace(b"max_size 100MB", b"max_size 56MB")
        target = self.directory / "white-gloss-panel.caddy"
        secured = Mock(st_mode=0o100644, st_uid=0, st_gid=0, st_nlink=1)
        with patch.object(keys, "LIB", self.directory), patch.object(Path, "lstat", return_value=secured):
            with patch.object(keys, "read_asset", return_value=prior):
                self.assertTrue(keys.require_safe_target(target, current, 0o644))
                for wrong_target, wrong_data in ((target.with_name("other.caddy"), current),
                                                 (target, current.replace(b"100MB", b"57MB"))):
                    with self.subTest(target=wrong_target, change=wrong_data):
                        with self.assertRaises(ValueError):
                            keys.require_safe_target(wrong_target, wrong_data, 0o644)
            with patch.object(keys, "read_asset", return_value=prior + b"# local override\n"):
                with self.assertRaises(ValueError):
                    keys.require_safe_target(target, current, 0o644)


if __name__ == "__main__":
    unittest.main()
