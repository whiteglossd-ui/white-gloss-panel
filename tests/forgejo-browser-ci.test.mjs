import assert from "node:assert/strict";
import test from "node:test";
import { isForgejoBrowserJob } from "../scripts/forgejo-browser-ci.mjs";

test("isolated browser checks require the real Forgejo job and its repository workspace", () => {
  const env = {
    FORGEJO_ACTIONS: "true",
    FORGEJO_SERVER_URL: "https://forgejo-h9qr.srv2077393.hstgr.cloud",
    FORGEJO_REPOSITORY: "White-Gloss/white-gloss-panel",
    FORGEJO_JOB: "browser",
    FORGEJO_RUN_NUMBER: "314",
    FORGEJO_WORKSPACE: "/work/panel",
  };
  const context = { env, platform: "linux", cwd: env.FORGEJO_WORKSPACE, realpath: path => path };

  assert.equal(isForgejoBrowserJob(context), true);
  for (const key of Object.keys(env)) {
    assert.equal(isForgejoBrowserJob({ ...context, env: { ...env, [key]: "" } }), false, key);
  }
  assert.equal(isForgejoBrowserJob({ ...context, cwd: "/local/panel" }), false);
  assert.equal(isForgejoBrowserJob({ ...context, platform: "darwin" }), false);
  assert.equal(isForgejoBrowserJob({ ...context, env: { ...env, FORGEJO_ACTIONS: "false" } }), false);
});
