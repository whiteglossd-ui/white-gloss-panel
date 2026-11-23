// The original repository can keep running its synthetic tests during migration.
const originalRepositoryId = "1402426813";

export function isPanelGitHubBrowserJob(env = process.env, platform = process.platform) {
  const repositoryId = env.PANEL_DEPLOY_REPOSITORY_ID || originalRepositoryId;
  return platform === "linux" && env.GITHUB_ACTIONS === "true" &&
    env.GITHUB_SERVER_URL === "https://github.com" && env.RUNNER_OS === "Linux" &&
    env.GITHUB_JOB === "browser" && /^[1-9]\d*$/.test(repositoryId) &&
    env.GITHUB_REPOSITORY_ID === repositoryId;
}
