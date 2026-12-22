import { setOutput } from "../services/github/set-output.service";
import { updateComment } from "../services/github/update-comment.service";
import { createPreviewEnvironments } from "../services/zephyr/create-preview-environments.service";
import type { PrimaryPreviewInputs } from "../types/primary-preview";
import { handlePrimaryPreview } from "./primary-preview.handler";

export async function handlePullRequestUpdated(
  primaryPreviewInputs: PrimaryPreviewInputs
): Promise<void> {
  const prActionType = "updated";

  if (primaryPreviewInputs.status !== "disabled") {
    await handlePrimaryPreview(primaryPreviewInputs, prActionType);
    return;
  }

  const previewEnvironments = await createPreviewEnvironments();

  // Disabling deployment creation for now to avoid wall of comments
  // await createDeployments(previewEnvironments);

  await updateComment(previewEnvironments, prActionType);

  setOutput(previewEnvironments);
}
