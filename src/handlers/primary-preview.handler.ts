import { setOutput as setGhOutput, warning } from "@actions/core";
import { context } from "@actions/github";

import { setOutput } from "../services/github/set-output.service";
import { updateComment } from "../services/github/update-comment.service";
import { loadPreviewDeployments } from "../services/zephyr/create-preview-environments.service";
import type { PullRequestHead } from "../services/zephyr/primary-preview";
import { selectPrimaryPreview } from "../services/zephyr/primary-preview";
import type { PreviewEnvironment } from "../types/preview-environment";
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

function getPullRequest(): PullRequestHead {
  const pullRequest = context.payload.pull_request;

  if (!pullRequest) {
    throw new Error("Pull request data not found");
  }

  return {
    ref: pullRequest.head.ref,
    sha: pullRequest.head.sha,
  };
}

async function resolvePrimaryPreview(
  inputs: EnabledPrimaryPreviewInputs,
  head: PullRequestHead
): Promise<{
  previewEnvironments: PreviewEnvironment[];
  primaryPreview: PrimaryPreviewStatus;
}> {
  if (inputs.status === "unavailable") {
    return {
      previewEnvironments: [],
      primaryPreview: { ...inputs, sourceSha: head.sha },
    };
  }

  try {
    const deployments = await loadPreviewDeployments({
      startedAt: Number(inputs.request.buildStartedAt),
      sha: head.sha,
      ref: head.ref,
    });
    return {
      previewEnvironments: deployments.map(
        ({ previewEnvironment }) => previewEnvironment
      ),
      primaryPreview: selectPrimaryPreview(
        inputs.request,
        deployments,
        head,
        inputs.upstreamError
      ),
    };
  } catch (error) {
    warning(`Could not read Zephyr deployment results: ${String(error)}`);
    return {
      previewEnvironments: [],
      primaryPreview: {
        applicationUid: inputs.request.applicationUid,
        reason:
          inputs.upstreamError ||
          "Could not read this build's deployment results. Check the Zephyr build logs.",
        sourceSha: head.sha,
        status: "unavailable",
      },
    };
  }
}

export async function handlePrimaryPreview(
  inputs: EnabledPrimaryPreviewInputs,
  prActionType?: "updated"
): Promise<void> {
  try {
    const pullRequest = getPullRequest();
    const { previewEnvironments, primaryPreview } = await resolvePrimaryPreview(
      inputs,
      pullRequest
    );
    const failure = await updateComment(
      previewEnvironments,
      prActionType,
      primaryPreview
    );
    if (failure) {
      reportPrimaryPreviewError(failure);
      return;
    }
    if (previewEnvironments.length > 0) {
      setOutput(previewEnvironments);
    }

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
