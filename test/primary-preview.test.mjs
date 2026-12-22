import assert from "node:assert/strict";
import test from "node:test";

import {
  findLivePullRequestFailure,
  parsePrimaryPreviewInputs,
  selectPrimaryPreview,
} from "../src/services/zephyr/primary-preview.ts";

const HOST_UID = "host.web.acme";
const REMOTE_UID = "remote.web.acme";
const HEAD = { ref: "feature/checkout", sha: "a".repeat(40) };
const TAG_URL = "https://host-tag.example.test";
const REQUEST = {
  applicationUid: HOST_UID,
  buildStartedAt: "1750000000000",
  tagId: "tag-42",
  tagName: "eph-pr-42",
  tagUrl: TAG_URL,
};

function deployment(applicationUid, overrides = {}) {
  const snapshotId = `${applicationUid}-snapshot`;
  return {
    deployResult: {
      snapshot: {
        application_uid: applicationUid,
        createdAt: Number(REQUEST.buildStartedAt) + 1,
        git: { branch: HEAD.ref, commit: HEAD.sha },
        snapshot_id: snapshotId,
        ...overrides.snapshot,
      },
      urls: overrides.urls ?? [`https://${snapshotId}.example.test`],
    },
    deployedVersions: overrides.deployedVersions ?? {
      ok: true,
      response: {
        entities: overrides.entities ?? [
          {
            deployTarget: "environment",
            deployTargetName: "staging",
            hostUrl: "https://host-staging.example.test",
            id: "env-1",
            snapshot_id: "host.web.acme-snapshot-old",
          },
          {
            deployTarget: "tag",
            deployTargetName: "web_feature_octocat",
            hostUrl: "https://host-octocat.example.test",
            id: "tag-7",
            snapshot_id: snapshotId,
          },
          {
            deployTarget: "tag",
            deployTargetName: "eph-pr-42",
            hostUrl: TAG_URL,
            id: "tag-42",
            snapshot_id: snapshotId,
          },
        ],
      },
    },
  };
}

function tagEntity(overrides) {
  return {
    deployTarget: "tag",
    deployTargetName: "eph-pr-42",
    hostUrl: TAG_URL,
    id: "tag-42",
    snapshot_id: "host.web.acme-snapshot",
    ...overrides,
  };
}

function inputs(values) {
  return parsePrimaryPreviewInputs((name) => values[name] ?? "");
}

function assertUnavailable(status, pattern) {
  assert.equal(status.status, "unavailable");
  assert.equal(status.sourceSha, HEAD.sha);
  assert.match(status.reason, pattern);
}

const MISSING_TAG_ID_PATTERN = /Missing: primary_tag_id\./u;
const CACHED_BUILD_PATTERN = /predates this build/u;
const FAILED_BUILD_PATTERN = /Stale HTML/u;
const HTTPS_ORIGIN_PATTERN = /https origin/u;
const NO_HOST_RESULT_PATTERN =
  /no Zephyr deploy result for host\.web\.acme \(deployed: remote\.web\.acme\)/u;
const NO_HOST_TAG_PATTERN =
  /lists no deployed version on tag "eph-pr-42" \(tag-42\) for host\.web\.acme/u;
const NO_UPPERCASE_HOST_RESULT_PATTERN =
  /no Zephyr deploy result for Host\.web\.acme/u;
const STALE_COMMIT_PATTERN =
  /from commit b{40}, not the pull request head a{40}/u;
const WRONG_BRANCH_PATTERN =
  /branch "main", not the pull request branch "feature\/checkout"/u;
const STALE_TAG_PATTERN =
  /serves snapshot host-previous, not this run's snapshot host\.web\.acme-snapshot/u;
const MISSING_TAG_PATTERN = /lists no deployed version on tag "eph-pr-42"/u;
const DUPLICATE_TAG_ID_PATTERN = /lists tag "eph-pr-42" \(tag-42\) 2 times/u;
const RENAMED_TAG_PATTERN = /is named "eph-pr-43", not "eph-pr-42"/u;
const DUPLICATE_TAG_NAME_PATTERN = /2 tags named "eph-pr-42"/u;
const RELOCATED_TAG_PATTERN = /reports https:\/\/other\.example\.test/u;
const SHARED_URL_PATTERN = /2 Zephyr targets of host\.web\.acme use/u;
const LOOKUP_FAILURE_PATTERN =
  /Could not verify tag "eph-pr-42": Expose ZE_CI_TOKEN/u;
const DUPLICATE_RESULT_PATTERN = /2 Zephyr deploy results for host\.web\.acme/u;
const INSECURE_VERSION_PATTERN = /no https version URL/u;
const CLOSED_PATTERN = /pull request is closed/u;
const HEAD_MOVED_PATTERN = /head moved to c{40}/u;

const ALL_INPUTS = {
  primary_application_uid: HOST_UID,
  primary_build_started_at: REQUEST.buildStartedAt,
  primary_tag: "eph-pr-42",
  primary_tag_id: "tag-42",
  primary_tag_url: TAG_URL,
};

test("stays disabled without primary inputs", () => {
  assert.deepEqual(inputs({}), { status: "disabled" });
});

test("requires every primary tag input together", () => {
  const parsed = inputs({ ...ALL_INPUTS, primary_tag_id: "" });

  assert.equal(parsed.status, "unavailable");
  assert.equal(parsed.applicationUid, HOST_UID);
  assert.match(parsed.reason, MISSING_TAG_ID_PATTERN);
});

test("accepts only an exact https origin as the tag URL", () => {
  for (const tagUrl of [
    "http://host-tag.example.test",
    "https://host-tag.example.test/",
    "https://host-tag.example.test/path",
    "https://HOST-tag.example.test",
    "https://user@host-tag.example.test",
    "https://*.example.test",
    "https://one.test,two.test",
    "https://host-tag.example.test:8443",
    "host-tag.example.test",
  ]) {
    const parsed = inputs({ ...ALL_INPUTS, primary_tag_url: tagUrl });

    assert.equal(parsed.status, "unavailable", tagUrl);
    assert.match(parsed.reason, HTTPS_ORIGIN_PATTERN);
  }

  assert.deepEqual(inputs(ALL_INPUTS), {
    request: REQUEST,
    status: "requested",
  });
});

test("an upstream failure marks the primary preview unavailable without tag inputs", () => {
  assert.deepEqual(
    inputs({
      primary_application_uid: HOST_UID,
      primary_preview_error: "The preview tag could not be ensured.",
    }),
    {
      applicationUid: HOST_UID,
      reason: "The preview tag could not be ensured.",
      status: "unavailable",
    }
  );
});

test("selects the requested host tag regardless of deployment and target order", () => {
  const expected = {
    preview: {
      applicationUid: HOST_UID,
      tagId: "tag-42",
      tagName: "eph-pr-42",
      url: TAG_URL,
      sourceSha: HEAD.sha,
      snapshotId: "host.web.acme-snapshot",
      versionUrl: "https://host.web.acme-snapshot.example.test",
    },
    status: "ready",
  };
  const host = deployment(HOST_UID);
  const reversedHost = deployment(HOST_UID, {
    entities: host.deployedVersions.response.entities.toReversed(),
  });

  assert.deepEqual(
    selectPrimaryPreview(REQUEST, [deployment(REMOTE_UID), host], HEAD),
    expected
  );
  assert.deepEqual(
    selectPrimaryPreview(REQUEST, [reversedHost, deployment(REMOTE_UID)], HEAD),
    expected
  );
});

test("rejects a run without a deploy result for the requested application", () => {
  assertUnavailable(
    selectPrimaryPreview(REQUEST, [deployment(REMOTE_UID)], HEAD),
    NO_HOST_RESULT_PATTERN
  );
});

test("does not accept the requested tag from another application", () => {
  const remoteWithTag = deployment(REMOTE_UID, {
    entities: [tagEntity({ snapshot_id: "remote.web.acme-snapshot" })],
  });
  const hostWithoutTag = deployment(HOST_UID, { entities: [] });

  assertUnavailable(
    selectPrimaryPreview(REQUEST, [remoteWithTag, hostWithoutTag], HEAD),
    NO_HOST_TAG_PATTERN
  );
  assertUnavailable(
    selectPrimaryPreview(
      { ...REQUEST, applicationUid: "Host.web.acme" },
      [deployment(HOST_UID)],
      HEAD
    ),
    NO_UPPERCASE_HOST_RESULT_PATTERN
  );
});

test("rejects builds that are not from the pull request head", () => {
  assertUnavailable(
    selectPrimaryPreview(
      REQUEST,
      [
        deployment(HOST_UID, {
          snapshot: { git: { branch: HEAD.ref, commit: "b".repeat(40) } },
        }),
      ],
      HEAD
    ),
    STALE_COMMIT_PATTERN
  );
  assertUnavailable(
    selectPrimaryPreview(
      REQUEST,
      [
        deployment(HOST_UID, {
          snapshot: { git: { branch: "main", commit: HEAD.sha } },
        }),
      ],
      HEAD
    ),
    WRONG_BRANCH_PATTERN
  );
});

test("a prior run of the same commit cannot supply a preview or diagnostic", () => {
  const result = selectPrimaryPreview(
    REQUEST,
    [
      deployment(HOST_UID, {
        snapshot: { createdAt: Number(REQUEST.buildStartedAt) - 1 },
      }),
    ],
    HEAD
  );
  assertUnavailable(result, CACHED_BUILD_PATTERN);
  assert.equal(result.diagnosticVersionUrl, undefined);
});

test("a current host version is diagnostic only if tag verification fails", () => {
  const host = deployment(HOST_UID, { entities: [] });
  const result = selectPrimaryPreview(REQUEST, [host], HEAD);
  assertUnavailable(result, MISSING_TAG_PATTERN);
  assert.equal(result.diagnosticVersionUrl, host.deployResult.urls[0]);
  assert.equal(result.preview, undefined);
  const failed = selectPrimaryPreview(
    REQUEST,
    [deployment(HOST_UID)],
    HEAD,
    "Stale HTML"
  );
  assertUnavailable(failed, FAILED_BUILD_PATTERN);
  assert.equal(failed.diagnosticVersionUrl, host.deployResult.urls[0]);
});

test("rejects a tag that still serves an earlier snapshot", () => {
  assertUnavailable(
    selectPrimaryPreview(
      REQUEST,
      [
        deployment(HOST_UID, {
          entities: [tagEntity({ snapshot_id: "host-previous" })],
        }),
      ],
      HEAD
    ),
    STALE_TAG_PATTERN
  );
});

test("rejects missing, ambiguous, renamed and relocated tags", () => {
  const cases = [
    [[], MISSING_TAG_PATTERN],
    [[tagEntity({}), tagEntity({})], DUPLICATE_TAG_ID_PATTERN],
    [[tagEntity({ deployTargetName: "eph-pr-43" })], RENAMED_TAG_PATTERN],
    [
      [
        tagEntity({}),
        tagEntity({ hostUrl: "https://other.example.test", id: "tag-43" }),
      ],
      DUPLICATE_TAG_NAME_PATTERN,
    ],
    [
      [tagEntity({ hostUrl: "https://other.example.test" })],
      RELOCATED_TAG_PATTERN,
    ],
    [
      [
        tagEntity({}),
        tagEntity({
          deployTarget: "environment",
          deployTargetName: "pr",
          id: "env-1",
        }),
      ],
      SHARED_URL_PATTERN,
    ],
    [[tagEntity({ deployTarget: "environment" })], MISSING_TAG_PATTERN],
  ];

  for (const [entities, pattern] of cases) {
    assertUnavailable(
      selectPrimaryPreview(REQUEST, [deployment(HOST_UID, { entities })], HEAD),
      pattern
    );
  }
});

test("explains why deployed versions could not be read", () => {
  assertUnavailable(
    selectPrimaryPreview(
      REQUEST,
      [
        deployment(HOST_UID, {
          deployedVersions: {
            ok: false,
            reason: "Expose ZE_CI_TOKEN to this action step.",
          },
        }),
      ],
      HEAD
    ),
    LOOKUP_FAILURE_PATTERN
  );
});

test("rejects duplicate deploy results and missing https version URLs", () => {
  assertUnavailable(
    selectPrimaryPreview(
      REQUEST,
      [deployment(HOST_UID), deployment(HOST_UID)],
      HEAD
    ),
    DUPLICATE_RESULT_PATTERN
  );
  assertUnavailable(
    selectPrimaryPreview(
      REQUEST,
      [deployment(HOST_UID, { urls: ["http://version.example.test"] })],
      HEAD
    ),
    INSECURE_VERSION_PATTERN
  );
});

test("requires a distinct immutable version and an identified snapshot", () => {
  for (const invalid of [
    { urls: [TAG_URL] },
    { urls: ["https://user@version.example.test"] },
    {
      snapshot: { snapshot_id: "" },
      entities: [tagEntity({ snapshot_id: "" })],
    },
  ]) {
    assert.equal(
      selectPrimaryPreview(REQUEST, [deployment(HOST_UID, invalid)], HEAD)
        .status,
      "unavailable"
    );
  }
});

test("writes only while the pull request is open at the built head", () => {
  assert.equal(
    findLivePullRequestFailure({ headSha: HEAD.sha, state: "open" }, HEAD),
    undefined
  );
  assert.match(
    findLivePullRequestFailure({ headSha: HEAD.sha, state: "closed" }, HEAD),
    CLOSED_PATTERN
  );
  assert.match(
    findLivePullRequestFailure(
      { headSha: "c".repeat(40), state: "open" },
      HEAD
    ),
    HEAD_MOVED_PATTERN
  );
});
