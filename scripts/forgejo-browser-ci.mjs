import { realpathSync } from "node:fs";

export function isForgejoBrowserJob({
  env = process.env,
  platform = process.platform,
  cwd = process.cwd(),
  realpath = realpathSync,
} = {}) {
  if (platform !== "linux" || env.FORGEJO_ACTIONS !== "true" ||
      env.FORGEJO_SERVER_URL !== "https://forgejo-h9qr.srv2077393.hstgr.cloud" ||
      env.FORGEJO_REPOSITORY !== "White-Gloss/white-gloss-panel" ||
      env.FORGEJO_JOB !== "browser" || !/^[1-9]\d*$/.test(env.FORGEJO_RUN_NUMBER ?? "") ||
      !env.FORGEJO_WORKSPACE) {
    return false;
  }
  try {
    return realpath(env.FORGEJO_WORKSPACE) === realpath(cwd);
  } catch {
    return false;
  }
}
