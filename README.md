# Zephyr Preview Environments

[![GitHub Marketplace](https://img.shields.io/badge/Marketplace-Zephyr%20Preview%20Environments-blue.svg)](https://github.com/marketplace/actions/zephyr-preview-environments)
[![CI](https://github.com/ZephyrCloudIO/zephyr-preview-environment-action/actions/workflows/on_pull_request.yml/badge.svg)](https://github.com/ZephyrCloudIO/zephyr-preview-environment-action/actions)

Automatically create and manage preview environments for your pull requests using [Zephyr Cloud](https://zephyr-cloud.io/). Get instant preview deployments with every PR to streamline your code review process.

## ✨ What it does

- 🚀 **Creates preview environments** when PRs are opened
- 🔄 **Updates environments** when PRs are updated
- 🧹 **Cleans up resources** when PRs are closed
- 💬 **Keeps one persistent deployment comment updated in place** with exact version, environment, tag, and dashboard links

## 🚀 Quick Start

### 1. Prerequisites

- A [Zephyr Cloud](https://zephyr-cloud.io/) account with your application deployed
- Zephyr authentication token (see [Authentication](#-authentication) below)
- GitHub repository with pull request access

### 2. Add to your workflow

Create `.github/workflows/preview-environments.yml`:

<!-- x-release-please-start-version -->

```yaml
name: Zephyr Preview Environments

on:
  pull_request:
    types: [ opened, synchronize, reopened, closed ]

permissions:
  contents: read
  pull-requests: write

jobs:
  preview:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      # Your build steps here
      - name: Build Your Application
        env:
          ZE_CI_TOKEN: ${{ secrets.ZE_CI_TOKEN }}
        run: |
          # Add your build commands
          npm ci && npm run build

      - name: Zephyr Preview Environments
        uses: ZephyrCloudIO/zephyr-preview-environment-action@v1.0.1
        env:
          ZE_CI_TOKEN: ${{ secrets.ZE_CI_TOKEN }}
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
```

<!-- x-release-please-end -->

### 3. That's it! 🎉

Your pull requests will now automatically get preview environments with URLs posted as comments.

## 🔐 Authentication

The build step authenticates to Zephyr with an organization CI token. The preview action then reads that build's deployment results and, through `zephyr-agent`, reuses the build's exchanged access token to identify exactly which environment and tag URLs point to each deployed snapshot. The cached exchange is keyed by the CI token, so `ZE_CI_TOKEN` must be visible to the action step too (step or job `env`). Without it the action still posts version links, skips the tag and environment table, and logs a warning. `github_token` is used only to manage pull request comments.

**Setup:**

1. Generate a token from **Organization Settings → CI Tokens** in [Zephyr Cloud](https://zephyr-cloud.io/)
2. Add it to your repository secrets as `ZE_CI_TOKEN`
3. Use it in your workflow, on both the build step and this action's step (or once in the job `env`):

   ```yaml
   env:
     ZE_CI_TOKEN: ${{ secrets.ZE_CI_TOKEN }}
   ```

GitHub Actions automatically provides the build actor metadata used during CI token exchange. Existing server-token pipelines should follow the [CI token migration guide](https://docs.zephyr-cloud.io/migrations/ci-token-migration).

### Comment author branding

GitHub controls a comment's author name and avatar from the token used to create it. The default `${{ secrets.GITHUB_TOKEN }}` always posts as `github-actions[bot]`; its avatar cannot be customized.

To post as a Zephyr-branded bot:

1. Create a GitHub App with the Zephyr name and logo.
2. Give it **Pull requests: Read and write** repository permission and install it on the target repositories.
3. Store its client ID as `ZEPHYR_APP_CLIENT_ID` and private key as `ZEPHYR_APP_PRIVATE_KEY`.
4. Generate an installation token and pass it to this action:

   <!-- x-release-please-start-version -->

   ```yaml
   - name: Create Zephyr GitHub App token
     id: zephyr-app-token
     uses: actions/create-github-app-token@v3
     with:
       client-id: ${{ vars.ZEPHYR_APP_CLIENT_ID }}
       private-key: ${{ secrets.ZEPHYR_APP_PRIVATE_KEY }}

   - name: Zephyr Preview Environments
     uses: ZephyrCloudIO/zephyr-preview-environment-action@v1.0.1
     with:
       github_token: ${{ steps.zephyr-app-token.outputs.token }}
   ```

   <!-- x-release-please-end -->

Comments will then use the GitHub App's `<app-slug>[bot]` identity and profile image.

## 📋 Configuration

### Inputs

| Input                      | Description                                                          | Required |
| -------------------------- | -------------------------------------------------------------------- | -------- |
| `github_token`             | GitHub token for API access                                          | ✅ Yes   |
| `primary_application_uid`  | Application UID of the primary preview host, such as `host.web.acme` | No       |
| `primary_build_started_at` | Unix time in milliseconds recorded immediately before building       | No       |
| `primary_tag`              | Name of the Zephyr tag that serves the primary preview               | No       |
| `primary_tag_id`           | ID of that Zephyr tag                                                | No       |
| `primary_tag_url`          | Exact https origin Zephyr returned for that tag                      | No       |
| `primary_preview_error`    | Reason the primary preview could not be built; marks it unavailable  | No       |

### Outputs

| Output                      | Description                                                              |
| --------------------------- | ------------------------------------------------------------------------ |
| `preview_environments_urls` | JSON object of preview environment version URLs, keyed by project name   |
| `primary_preview`           | JSON of the verified primary preview; unset unless it is ready           |
| `primary_preview_error`     | Why the primary preview is unavailable; set instead of `primary_preview` |

### Primary preview

Without the `primary_*` inputs the action behaves as before. To give reviewers one stable link per pull request, create a Zephyr tag that follows the pull request branch, build the host, then pass the tag's identity to the action. Set `primary_application_uid`, `primary_build_started_at`, `primary_tag`, `primary_tag_id` and `primary_tag_url` together. Pass `primary_tag_url` exactly as Zephyr returned it; the action does not build tag URLs.

The action publishes the tag as the primary preview only when all of these hold:

- This run has exactly one deploy result for `primary_application_uid`, built from the pull request head commit and branch. Check out the pull request head (`ref: ${{ github.event.pull_request.head.sha }}`) before building: the default merge commit never matches.
- Zephyr lists exactly one tag with `primary_tag_id` on that application, named `primary_tag`, with `primary_tag_url` as its URL, and no other target of the application uses that URL.
- That tag now serves the snapshot this run deployed.
- The pull request is still open and its head is still the commit this run built.

Then the summary shows a **Primary preview** row with the tag link, the commit and the immutable version link, and the action sets `primary_preview`:

```json
{
  "applicationUid": "host.web.acme",
  "tagId": "tag-id",
  "tagName": "eph-pr-42",
  "url": "https://tag.example.test",
  "sourceSha": "<full commit SHA>",
  "snapshotId": "<snapshot id>",
  "versionUrl": "https://version.example.test"
}
```

Record `primary_build_started_at` immediately before the build on the same runner. Primary mode excludes results cached before that time or from a different commit or branch. When verification fails, the summary shows the reason and `primary_preview_error` replaces `primary_preview`. A verified immutable host version remains available for diagnosis only, never as the preview. When the pull request is closed or its head moved on, the run does not touch the summary. Pass `primary_preview_error` if provisioning or the build failed so the action can mark the same summary unavailable.

Version and dashboard links for every other application keep working as before.

<!-- x-release-please-start-version -->

```yaml
- name: Build the preview after provisioning the tag
  id: build
  env:
    ZE_CI_TOKEN: ${{ secrets.ZE_CI_TOKEN }}
  run: |
    echo "started_at=$(node -p 'Date.now()')" >> "$GITHUB_OUTPUT"
    npm run build

- name: Zephyr Preview Environments
  id: zephyr-preview
  if: ${{ !cancelled() }}
  uses: ZephyrCloudIO/zephyr-preview-environment-action@v1.0.1
  env:
    ZE_CI_TOKEN: ${{ secrets.ZE_CI_TOKEN }}
  with:
    github_token: ${{ secrets.GITHUB_TOKEN }}
    primary_application_uid: host.web.acme
    primary_build_started_at: ${{ steps.build.outputs.started_at }}
    primary_tag: ${{ steps.tag.outputs.name }}
    primary_tag_id: ${{ steps.tag.outputs.id }}
    primary_tag_url: ${{ steps.tag.outputs.url }}
    primary_preview_error: ${{ steps.tag.outcome != 'success' && 'The preview tag could not be ensured.' || steps.build.outcome != 'success' && 'The build failed.' || '' }}
```

<!-- x-release-please-end -->

## 🛠️ Troubleshooting

### Common Issues

**❌ Permission denied errors**

```
Missing required workflow permissions
```

→ Add the required permissions to your workflow (see Quick Start example)

**❌ No deployed apps found**

```
No deployed apps found. Make sure you have built it and deployed it to Zephyr Cloud
```

→ Ensure your application is built and deployed to Zephyr before running the action

**❌ Invalid GitHub token**

```
GitHub token lacks required scopes
```

→ Use `${{ secrets.GITHUB_TOKEN }}` or ensure your PAT has `repo` scope

### Getting Help

- 📖 [Zephyr Documentation](https://docs.zephyr-cloud.io/)
- 💬 [Open an issue](https://github.com/ZephyrCloudIO/zephyr-preview-environment-action/issues)
- 🌟 [Examples repository](https://github.com/ZephyrCloudIO/zephyr-examples)

## 🚢 Releasing

Releases are automated with [release-please](https://github.com/googleapis/release-please). Merge pull requests into `main` with [Conventional Commits](https://www.conventionalcommits.org/) titles (`fix:`, `feat:`, `feat!:`). A release pull request then tracks the next version, `CHANGELOG.md`, and the version in the usage snippets above. Merging it creates the `vX.Y.Z` tag and the GitHub release.

`index.js` is committed, not built at release time. Run `pnpm build` in any pull request that changes `src/` or dependencies.

## 📄 License

This project is licensed under the Apache License 2.0 - see the [LICENSE](LICENSE) file for details.

---

**Made with ❤️ by [Zephyr Cloud](https://zephyr-cloud.io/)**
