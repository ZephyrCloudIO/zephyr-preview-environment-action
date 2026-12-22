import type {
  PrimaryPreviewInputs,
  PrimaryPreviewRequest,
  PrimaryPreviewStatus,
} from "../../types/primary-preview";
import type { PreviewDeployment } from "./create-preview-environments.service";

export const PRIMARY_PREVIEW_ERROR_INPUT = "primary_preview_error";
const UNIX_MILLISECONDS = /^[1-9]\d{12}$/u;

const PRIMARY_PREVIEW_REQUEST_INPUTS = [
  ["applicationUid", "primary_application_uid"],
  ["buildStartedAt", "primary_build_started_at"],
  ["tagName", "primary_tag"],
  ["tagId", "primary_tag_id"],
  ["tagUrl", "primary_tag_url"],
] as const satisfies ReadonlyArray<
  readonly [keyof PrimaryPreviewRequest, string]
>;

type PrimaryDeployment = Pick<
  PreviewDeployment,
  "deployedVersions" | "deployResult"
>;

interface DeployedTarget {
  deployTarget?: unknown;
  deployTargetName?: unknown;
  hostUrl?: unknown;
  id?: unknown;
  snapshot_id?: unknown;
}

export interface PullRequestHead {
  ref: string;
  sha: string;
}

export interface LivePullRequest {
  headSha: string;
  state: string;
}

const DNS_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u;

export function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.origin === value &&
      DNS_HOST.test(url.host)
    );
  } catch {
    return false;
  }
}

export function parsePrimaryPreviewInputs(
  readInput: (name: string) => string
): PrimaryPreviewInputs {
  const request = Object.fromEntries(
    PRIMARY_PREVIEW_REQUEST_INPUTS.map(([key, name]) => [key, readInput(name)])
  ) as Record<keyof PrimaryPreviewRequest, string>;
  const upstreamError = readInput(PRIMARY_PREVIEW_ERROR_INPUT);
  const applicationUid = request.applicationUid || undefined;

  const missingInputs = PRIMARY_PREVIEW_REQUEST_INPUTS.filter(
    ([key]) => !request[key]
  ).map(([, name]) => name);

  if (upstreamError && missingInputs.length > 0) {
    return { applicationUid, reason: upstreamError, status: "unavailable" };
  }
  if (missingInputs.length === PRIMARY_PREVIEW_REQUEST_INPUTS.length) {
    return { status: "disabled" };
  }

  if (missingInputs.length > 0) {
    return {
      applicationUid,
      reason: `Set all primary preview inputs together. Missing: ${missingInputs.join(", ")}.`,
      status: "unavailable",
    };
  }

  if (
    !UNIX_MILLISECONDS.test(request.buildStartedAt) ||
    Number(request.buildStartedAt) > Date.now()
  ) {
    return {
      applicationUid,
      reason:
        "Set primary_build_started_at to the build start time in Unix milliseconds.",
      status: "unavailable",
    };
  }

  if (!isHttpsOrigin(request.tagUrl)) {
    return {
      applicationUid,
      reason: `primary_tag_url must be the tag's https origin exactly as Zephyr returned it, such as https://tag.example.test, not "${request.tagUrl}".`,
      status: "unavailable",
    };
  }

  return upstreamError
    ? { request, status: "requested", upstreamError }
    : { request, status: "requested" };
}

function getDeployedTargets(response: unknown): DeployedTarget[] {
  if (!response || typeof response !== "object") {
    return [];
  }

  const { entities } = response as { entities?: unknown };
  if (!Array.isArray(entities)) {
    return [];
  }

  return entities.filter(
    (entity): entity is DeployedTarget =>
      Boolean(entity) && typeof entity === "object"
  );
}

function findTagFailure(
  request: PrimaryPreviewRequest,
  response: unknown,
  snapshotId: string
): string | undefined {
  const targets = getDeployedTargets(response);
  const tags = targets.filter(({ deployTarget }) => deployTarget === "tag");
  const tagLabel = `tag "${request.tagName}" (${request.tagId})`;
  const tagsWithId = tags.filter(({ id }) => id === request.tagId);

  if (tagsWithId.length !== 1) {
    return tagsWithId.length === 0
      ? `Zephyr lists no deployed version on ${tagLabel} for ${request.applicationUid}. Check that the tag exists on this application and that its conditions match this build.`
      : `Zephyr lists ${tagLabel} ${tagsWithId.length} times for ${request.applicationUid}; expected exactly one.`;
  }

  const [tag] = tagsWithId;

  if (tag.deployTargetName !== request.tagName) {
    return `Zephyr tag ${request.tagId} is named "${String(tag.deployTargetName)}", not "${request.tagName}".`;
  }

  const tagsWithName = tags.filter(
    ({ deployTargetName }) => deployTargetName === request.tagName
  );
  if (tagsWithName.length !== 1) {
    return `Zephyr lists ${tagsWithName.length} tags named "${request.tagName}" for ${request.applicationUid}; expected exactly one.`;
  }

  if (tag.hostUrl !== request.tagUrl) {
    return `Zephyr reports ${String(tag.hostUrl)} for ${tagLabel}, not primary_tag_url ${request.tagUrl}.`;
  }

  const targetsWithUrl = targets.filter(
    ({ hostUrl }) => hostUrl === request.tagUrl
  );
  if (targetsWithUrl.length !== 1) {
    return `${targetsWithUrl.length} Zephyr targets of ${request.applicationUid} use ${request.tagUrl}; expected only ${tagLabel}.`;
  }

  if (tag.snapshot_id !== snapshotId) {
    return `${tagLabel} serves snapshot ${String(tag.snapshot_id ?? "none")}, not this run's snapshot ${snapshotId}. The tag did not advance to this build; check its conditions.`;
  }

  return undefined;
}

function findPrimaryDeployment(
  request: PrimaryPreviewRequest,
  deployments: PrimaryDeployment[],
  head: PullRequestHead
): PrimaryDeployment | string {
  const { applicationUid } = request;
  const primaryDeployments = deployments.filter(
    ({ deployResult }) =>
      deployResult.snapshot.application_uid === applicationUid
  );

  if (primaryDeployments.length === 0) {
    const deployedApplications =
      deployments
        .map(({ deployResult }) => deployResult.snapshot.application_uid)
        .toSorted()
        .join(", ") || "none";
    return `This run has no Zephyr deploy result for ${applicationUid} (deployed: ${deployedApplications}). Build and deploy it in this job before this action runs.`;
  }

  if (primaryDeployments.length > 1) {
    return `This run has ${primaryDeployments.length} Zephyr deploy results for ${applicationUid}; expected exactly one.`;
  }

  const [{ deployResult: host }] = primaryDeployments;
  const { git } = host.snapshot;

  if (!(host.snapshot.createdAt >= Number(request.buildStartedAt))) {
    return `The ${applicationUid} deployment predates this build or has no creation time. Build and deploy the host in this job.`;
  }

  if (git.commit !== head.sha) {
    return `The ${applicationUid} build is from commit ${git.commit}, not the pull request head ${head.sha}. Check out the pull request head commit before building.`;
  }

  if (git.branch !== head.ref) {
    return `The ${applicationUid} build reports branch "${git.branch}", not the pull request branch "${head.ref}".`;
  }

  if (!host.snapshot.snapshot_id?.trim()) {
    return `The ${applicationUid} build has no snapshot ID.`;
  }
  const [version] = host.urls;
  if (!(version && isHttpsOrigin(version)) || version === request.tagUrl) {
    return `The ${applicationUid} build has no https version URL distinct from its tag.`;
  }

  return primaryDeployments[0];
}

export function selectPrimaryPreview(
  request: PrimaryPreviewRequest,
  deployments: PrimaryDeployment[],
  head: PullRequestHead,
  upstreamError?: string
): PrimaryPreviewStatus {
  const unavailable = (
    reason: string,
    diagnosticVersionUrl?: string
  ): PrimaryPreviewStatus => ({
    diagnosticVersionUrl,
    applicationUid: request.applicationUid,
    reason,
    sourceSha: head.sha,
    status: "unavailable",
  });
  const primaryDeployment = findPrimaryDeployment(request, deployments, head);

  if (typeof primaryDeployment === "string") {
    return unavailable(upstreamError || primaryDeployment);
  }

  const { deployedVersions, deployResult } = primaryDeployment;
  const { snapshot } = deployResult;
  const [versionUrl] = deployResult.urls;

  if (upstreamError) {
    return unavailable(upstreamError, versionUrl);
  }
  if (!deployedVersions.ok) {
    return unavailable(
      `Could not verify tag "${request.tagName}": ${deployedVersions.reason}`,
      versionUrl
    );
  }

  const tagFailure = findTagFailure(
    request,
    deployedVersions.response,
    snapshot.snapshot_id
  );

  if (tagFailure) {
    return unavailable(tagFailure, versionUrl);
  }

  return {
    preview: {
      applicationUid: request.applicationUid,
      tagId: request.tagId,
      tagName: request.tagName,
      url: request.tagUrl,
      sourceSha: snapshot.git.commit,
      snapshotId: snapshot.snapshot_id,
      versionUrl,
    },
    status: "ready",
  };
}

export function findLivePullRequestFailure(
  livePullRequest: LivePullRequest,
  head: PullRequestHead
): string | undefined {
  if (livePullRequest.state !== "open") {
    return `The pull request is ${livePullRequest.state}, so this run did not update its preview summary.`;
  }

  if (livePullRequest.headSha !== head.sha) {
    return `The pull request head moved to ${livePullRequest.headSha} after this run started for ${head.sha}; the run for the new head publishes the preview.`;
  }

  return undefined;
}
