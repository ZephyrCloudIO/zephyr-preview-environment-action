import type { DeployResult } from "zephyr-agent";
import { getAllAppDeployResults } from "zephyr-agent";

import type { PreviewEnvironment } from "../../types/preview-environment";
import type { DeployedVersionsLookup } from "./get-affected-deployment-targets";
import {
  fetchDeployedVersions,
  findAffectedDeploymentTargets,
} from "./get-affected-deployment-targets";
import { getDashboardVersionUrl } from "./get-dashboard-url";

export const NO_DEPLOYED_APPS_MESSAGE =
  "No deployed apps found. Make sure you have built it and deployed it to Zephyr Cloud (check our documentation: https://docs.zephyr-cloud.io/general/get-started)";

export interface PreviewDeployment {
  deployedVersions: DeployedVersionsLookup;
  deployResult: DeployResult;
  previewEnvironment: PreviewEnvironment;
}

export async function loadPreviewDeployments(build?: {
  startedAt: number;
  sha: string;
  ref: string;
}): Promise<PreviewDeployment[]> {
  const results = Object.values(await getAllAppDeployResults());
  const deployments = build
    ? results.filter(
        ({ snapshot }) =>
          snapshot.createdAt >= build.startedAt &&
          snapshot.git.commit === build.sha &&
          snapshot.git.branch === build.ref
      )
    : results;

  return await Promise.all(
    deployments.map(async (deployResult) => {
      const { snapshot, urls } = deployResult;
      const deployedVersions = await fetchDeployedVersions(snapshot);
      const affectedTargets = findAffectedDeploymentTargets(
        deployedVersions.ok ? deployedVersions.response : undefined,
        snapshot.snapshot_id
      );

      return {
        deployedVersions,
        deployResult,
        previewEnvironment: {
          ...affectedTargets,
          dashboardUrl: getDashboardVersionUrl(snapshot),
          deployedAt: snapshot.createdAt,
          projectName: snapshot.uid.app_name,
          urls,
        },
      };
    })
  );
}

export async function createPreviewEnvironments(): Promise<
  PreviewEnvironment[]
> {
  const deployments = await loadPreviewDeployments();

  if (!deployments.length) {
    throw new Error(NO_DEPLOYED_APPS_MESSAGE);
  }

  return deployments.map(({ previewEnvironment }) => previewEnvironment);
}
