import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDeploymentTargetsTable,
  buildPrimaryPreviewSection,
  buildVersionLink,
} from "../src/services/github/preview-links.ts";

const VERSION_LINK_PATTERN =
  /\[Version ↗\]\(https:\/\/version\.example\.com\)/u;
const ENVIRONMENT_LINK_PATTERN =
  /\| jarvis \| Environment \| \[staging ↗\]\(https:\/\/staging\.example\.com\) \|/u;
const TAG_LINK_PATTERN =
  /\| jarvis \| Tag \| \[pr-94 ↗\]\(https:\/\/pr-94\.example\.com\) \|/u;
const ESCAPED_TAG_LINK_PATTERN =
  /\| jarvis \| Tag \| \[release\\\|candidate\\\] ↗\]\(https:\/\/release\.example\.com\) \|/u;
const TARGETS_HEADING_PATTERN = /#### Affected deployment targets/u;
const TARGETS_HEADER_PATTERN = /\| Application \| Type \| Target \|/u;

test("shows the version link in the deployment table", () => {
  const body = buildVersionLink({
    projectName: "jarvis",
    urls: ["https://version.example.com"],
  });

  assert.match(body, VERSION_LINK_PATTERN);
});

test("shows affected environments and tags in a separate table", () => {
  const body = buildDeploymentTargetsTable([
    {
      dashboardUrl: "https://app.zephyr-cloud.io/version",
      deployedAt: Date.UTC(2026, 7, 3, 12, 0),
      environmentUrls: [
        { name: "staging", url: "https://staging.example.com" },
      ],
      projectName: "jarvis",
      tagUrls: [{ name: "pr-94", url: "https://pr-94.example.com" }],
      urls: ["https://version.example.com"],
    },
  ]);

  assert.ok(body);
  assert.match(body, TARGETS_HEADING_PATTERN);
  assert.match(body, TARGETS_HEADER_PATTERN);
  assert.match(body, ENVIRONMENT_LINK_PATTERN);
  assert.match(body, TAG_LINK_PATTERN);
});

test("escapes target names that could break the deployment table", () => {
  const body = buildDeploymentTargetsTable([
    {
      projectName: "jarvis",
      tagUrls: [
        { name: "release|candidate]", url: "https://release.example.com" },
      ],
      urls: ["https://version.example.com"],
    },
  ]);

  assert.ok(body);
  assert.match(body, ESCAPED_TAG_LINK_PATTERN);
});

test("omits the deployment targets table when no targets were affected", () => {
  const body = buildDeploymentTargetsTable([
    {
      environmentUrls: [],
      projectName: "jarvis",
      tagUrls: [],
      urls: ["https://version.example.com"],
    },
  ]);

  assert.equal(body, undefined);
});

const COMMIT_SHA = "d".repeat(40);
const commitUrl = (sha) => `https://github.example.test/acme/web/commit/${sha}`;
const READY_PRIMARY_ROW =
  "| host.web.acme | [eph-pr-42 ↗](https://host-tag.example.test) | [`ddddddd`](https://github.example.test/acme/web/commit/dddddddddddddddddddddddddddddddddddddddd) | [Version ↗](https://version.example.test) |";
const TAG_ORIGIN_PATTERN = /host-tag\.example\.test/u;
const UNAVAILABLE_PATTERN =
  /❌ \*\*Unavailable\*\* for host\.web\.acme at \[`ddddddd`\]\(https:\/\/github\.example\.test\/acme\/web\/commit\/d{40}\): Tag \\<b\\> serves snapshot old\./u;

test("links the primary tag next to its immutable version", () => {
  const section = buildPrimaryPreviewSection(
    {
      preview: {
        applicationUid: "host.web.acme",
        snapshotId: "snapshot-current",
        sourceSha: COMMIT_SHA,
        tagId: "tag-42",
        tagName: "eph-pr-42",
        url: "https://host-tag.example.test",
        versionUrl: "https://version.example.test",
      },
      status: "ready",
    },
    commitUrl
  );

  assert.ok(section.split("\n").includes(READY_PRIMARY_ROW), section);
});

test("an unavailable primary preview shows the reason without any tag link", () => {
  const section = buildPrimaryPreviewSection(
    {
      applicationUid: "host.web.acme",
      reason: "Tag <b> serves snapshot old.",
      diagnosticVersionUrl: "https://diag.example.test",
      sourceSha: COMMIT_SHA,
      status: "unavailable",
    },
    commitUrl
  );

  assert.match(section, UNAVAILABLE_PATTERN);
  assert.ok(
    section.includes(
      "[Immutable version for diagnosis only](https://diag.example.test)"
    )
  );
  assert.doesNotMatch(section, TAG_ORIGIN_PATTERN);
});
