import { getInput, setOutput as setGhOutput, warning } from "@actions/core";
import { context, getOctokit } from "@actions/github";

import { setOutput } from "../services/github/set-output.service";
import { updateComment } from "../services/github/update-comment.service";
import { loadPreviewDeployments } from "../services/zephyr/create-preview-environments.service";
import type {
  LivePullRequest,
  PullRequestHead,
} from "../services/zephyr/primary-preview";
import {
  findLivePullRequestFailure,
  selectPrimaryPreview,
} from "../services/zephyr/primary-preview";
import type {
  PrimaryPreviewInputs,
  PrimaryPreviewStatus,
} from "../types/primary-preview";

type EnabledPrimaryPreviewInputs = Exclude<
  PrimaryPreviewInputs,
  { status: "disabled" }
>;

export function reportPrimaryPreviewError(reason: string): void {
  warning(`Primary preview unavailable: ${reason}`);
  setGhOutput("primary_preview_error", reason);
}

function getPullRequest(): PullRequestHead & { number: number } {
  const pullRequest = context.payload.pull_request;

  if (!pullRequest) {
    throw new Error("Pull request data not found");
  }

  return {
    number: pullRequest.number,
    ref: pullRequest.head.ref,
    sha: pullRequest.head.sha,
  };
}

async function getLivePullRequest(
  pullNumber: number
): Promise<LivePullRequest> {
  const octokit = getOctokit(getInput("github_token"));
  const { data } = await octokit.rest.pulls.get({
    owner: context.repo.owner,
    pull_number: pullNumber,
    repo: context.repo.repo,
  });

  return { headSha: data.head.sha, state: data.state };
}

export async function handlePrimaryPreview(
  inputs: EnabledPrimaryPreviewInputs,
  prActionType?: "updated"
): Promise<void> {
  try {
    const pullRequest = getPullRequest();
    const deployments =
      inputs.status === "requested" ? await loadPreviewDeployments() : [];
    const previewEnvironments = deployments.map(
      ({ previewEnvironment }) => previewEnvironment
    );
    const primaryPreview: PrimaryPreviewStatus =
      inputs.status === "requested"
        ? selectPrimaryPreview(inputs.request, deployments, pullRequest)
        : { ...inputs, sourceSha: pullRequest.sha };

    if (previewEnvironments.length > 0) {
      setOutput(previewEnvironments);
    }

    const livePullRequestFailure = findLivePullRequestFailure(
      await getLivePullRequest(pullRequest.number),
      pullRequest
    );

    if (livePullRequestFailure) {
      reportPrimaryPreviewError(livePullRequestFailure);
      return;
    }

    await updateComment(previewEnvironments, prActionType, primaryPreview);

    if (primaryPreview.status === "ready") {
      setGhOutput("primary_preview", JSON.stringify(primaryPreview.preview));
      return;
    }

    reportPrimaryPreviewError(primaryPreview.reason);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    reportPrimaryPreviewError(
      `Could not publish the primary preview: ${message}`
    );
    throw error;
  }
}
