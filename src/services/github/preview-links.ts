import type {
  PreviewDeploymentTarget,
  PreviewEnvironment,
} from "../../types/preview-environment";
import type { PrimaryPreviewStatus } from "../../types/primary-preview";

const SHORT_COMMIT_HASH_LENGTH = 7;
const MARKDOWN_SPECIAL_CHARACTERS = /[\\`*_{}[\]()<>#+!|~]/gu;

function escapeTableLinkLabel(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|")
    .replaceAll("]", "\\]");
}

function escapeMarkdownText(value: string): string {
  return value.replaceAll(MARKDOWN_SPECIAL_CHARACTERS, "\\$&");
}

function buildCommitLink(
  sha: string,
  getCommitUrl: (sha: string) => string
): string {
  return `[\`${escapeMarkdownText(sha.slice(0, SHORT_COMMIT_HASH_LENGTH))}\`](${getCommitUrl(sha)})`;
}

export function buildPrimaryPreviewSection(
  primaryPreview: PrimaryPreviewStatus,
  getCommitUrl: (sha: string) => string
): string {
  const heading = "#### Primary preview";

  if (primaryPreview.status === "ready") {
    const { preview } = primaryPreview;

    return `${heading}

| Application | Preview | Commit | Immutable version |
| :-- | :-- | :-- | :-- |
| ${escapeMarkdownText(preview.applicationUid)} | [${escapeTableLinkLabel(preview.tagName)} ↗](${preview.url}) | ${buildCommitLink(preview.sourceSha, getCommitUrl)} | [Version ↗](${preview.versionUrl}) |`;
  }

  const application = primaryPreview.applicationUid
    ? ` for ${escapeMarkdownText(primaryPreview.applicationUid)}`
    : "";

  const diagnostic = primaryPreview.diagnosticVersionUrl
    ? `\n\n[Immutable version for diagnosis only](${primaryPreview.diagnosticVersionUrl})`
    : "";
  return `${heading}

❌ **Unavailable**${application} at ${buildCommitLink(primaryPreview.sourceSha, getCommitUrl)}: ${escapeMarkdownText(primaryPreview.reason)}${diagnostic}`;
}

function buildTargetRows(
  projectName: string,
  type: "Environment" | "Tag",
  targets: PreviewDeploymentTarget[] | undefined
): string[] {
  return (targets ?? []).map(
    (target) =>
      `| ${escapeTableLinkLabel(projectName)} | ${type} | [${escapeTableLinkLabel(target.name)} ↗](${target.url}) |`
  );
}

export function buildVersionLink(
  previewEnvironment: PreviewEnvironment
): string {
  return `[Version ↗](${previewEnvironment.urls[0]})`;
}

export function buildDeploymentTargetsTable(
  previewEnvironments: PreviewEnvironment[]
): string | undefined {
  const rows = previewEnvironments.flatMap((previewEnvironment) => [
    ...buildTargetRows(
      previewEnvironment.projectName,
      "Environment",
      previewEnvironment.environmentUrls
    ),
    ...buildTargetRows(
      previewEnvironment.projectName,
      "Tag",
      previewEnvironment.tagUrls
    ),
  ]);

  if (rows.length === 0) {
    return undefined;
  }

  return `#### Affected deployment targets

| Application | Type | Target |
| :-- | :-- | :-- |
${rows.join("\n")}`;
}
