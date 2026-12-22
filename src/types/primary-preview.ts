export interface PrimaryPreviewRequest {
  applicationUid: string;
  buildStartedAt: string;
  tagId: string;
  tagName: string;
  tagUrl: string;
}

export interface PrimaryPreview {
  applicationUid: string;
  snapshotId: string;
  sourceSha: string;
  tagId: string;
  tagName: string;
  url: string;
  versionUrl: string;
}

export type PrimaryPreviewInputs =
  | { applicationUid?: string; reason: string; status: "unavailable" }
  | {
      request: PrimaryPreviewRequest;
      status: "requested";
      upstreamError?: string;
    }
  | { status: "disabled" };

export type PrimaryPreviewStatus =
  | {
      applicationUid?: string;
      diagnosticVersionUrl?: string;
      reason: string;
      sourceSha: string;
      status: "unavailable";
    }
  | { preview: PrimaryPreview; status: "ready" };
