import { getInput } from "@actions/core";
import { context, getOctokit } from "@actions/github";

import type { PreviewEnvironment } from "../../types/preview-environment";
import type { PrimaryPreviewStatus } from "../../types/primary-preview";
import { findLivePullRequestFailure } from "../zephyr/primary-preview";
import { createComment } from "./create-comment.service";
import {
  getCommentBody,
  mergePreviewEnvironments,
} from "./get-comment-body.service";
import {
  findCurrentPreviewComment,
  findManagedPreviewComments,
  findPersistentPreviewComment,
  getPreviewCommentOperations,
} from "./preview-comment";

export async function updateComment(
  previewEnvironments: PreviewEnvironment[],
  prActionType?: "updated" | "closed",
  primaryPreview?: PrimaryPreviewStatus
): Promise<string | undefined> {
  const githubToken = getInput("github_token");
  const octokit = getOctokit(githubToken);

  const { repo, payload } = context;
  const { owner, repo: repoName } = repo;

  if (!payload.pull_request) {
    throw new Error("Pull request data not found");
  }

  const { number: prNumber } = payload.pull_request;

  const comments = await octokit.paginate(octokit.rest.issues.listComments, {
    owner,
    repo: repoName,
    issue_number: prNumber,
    per_page: 100,
  });

  const managedComments = findManagedPreviewComments(comments);
  const currentComment = findCurrentPreviewComment(comments);
  const persistentComment = findPersistentPreviewComment(comments);

  const currentEnvironments =
    primaryPreview?.status === "unavailable" ? [] : previewEnvironments;
  const mergedPreviewEnvironments = primaryPreview
    ? currentEnvironments
    : mergePreviewEnvironments(currentComment?.body, currentEnvironments);

  const [operation] = getPreviewCommentOperations(
    managedComments.length > 0,
    prActionType
  );
  if (!operation) {
    return;
  }
  if (primaryPreview) {
    const { data } = await octokit.rest.pulls.get({
      owner,
      pull_number: prNumber,
      repo: repoName,
    });
    const failure = findLivePullRequestFailure(
      { headSha: data.head.sha, state: data.state },
      { sha: payload.pull_request.head.sha, ref: payload.pull_request.head.ref }
    );
    if (failure) {
      return failure;
    }
  }
  if (operation === "create-active") {
    await createComment(mergedPreviewEnvironments, primaryPreview);
    return;
  }

  if (operation === "update-existing") {
    if (!persistentComment) {
      throw new Error("Persistent preview comment not found");
    }

    await octokit.rest.issues.updateComment({
      owner,
      repo: repoName,
      comment_id: persistentComment.id,
      body: getCommentBody(mergedPreviewEnvironments, primaryPreview),
    });
  }

  const commentsToDelete =
    operation === "delete-existing"
      ? managedComments
      : managedComments.filter(
          (comment) => comment.id !== persistentComment?.id
        );

  await Promise.all(
    commentsToDelete.map((comment) =>
      octokit.rest.issues.deleteComment({
        owner,
        repo: repoName,
        comment_id: comment.id,
      })
    )
  );
}
