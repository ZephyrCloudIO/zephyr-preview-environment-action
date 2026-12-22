import { setOutput } from "../services/github/set-output.service";
import { updateComment } from "../services/github/update-comment.service";
import { createPreviewEnvironments } from "../services/zephyr/create-preview-environments.service";
import type { PrimaryPreviewInputs } from "../types/primary-preview";
import { reportPrimaryPreviewError } from "./primary-preview.handler";

export async function handlePullRequestClosed(
  primaryPreviewInputs: PrimaryPreviewInputs
): Promise<void> {
  if (primaryPreviewInputs.status !== "disabled") {
    reportPrimaryPreviewError(
      "The pull request is closed, so no primary preview is published."
    );
    return;
  }

  const previewEnvironments = await createPreviewEnvironments();

  const prActionType = "closed";
  await updateComment(previewEnvironments, prActionType);

  // Disabling deployment creation for now to avoid wall of comments
  // await deactivateDeployments(previewEnvironments);

  setOutput(previewEnvironments);
}
