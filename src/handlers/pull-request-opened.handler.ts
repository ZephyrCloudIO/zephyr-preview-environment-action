import { setOutput } from "../services/github/set-output.service";
import { updateComment } from "../services/github/update-comment.service";
import { createPreviewEnvironments } from "../services/zephyr/create-preview-environments.service";
import type { PrimaryPreviewInputs } from "../types/primary-preview";
import { handlePrimaryPreview } from "./primary-preview.handler";

export async function handlePullRequestOpened(
  primaryPreviewInputs: PrimaryPreviewInputs
): Promise<void> {
  if (primaryPreviewInputs.status !== "disabled") {
    await handlePrimaryPreview(primaryPreviewInputs);
    return;
  }

  const previewEnvironments = await createPreviewEnvironments();

  // Disabling deployment creation for now to avoid wall of comments
  // await createDeployments(previewEnvironments);

  await updateComment(previewEnvironments);

  setOutput(previewEnvironments);
}
