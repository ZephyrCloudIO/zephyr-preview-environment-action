import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const BUNDLE_PATH = fileURLToPath(new URL("../index.js", import.meta.url));
const NOT_A_PULL_REQUEST = /only be triggered on pull requests/u;

// Regression: zephyr-agent's ESM build calls createRequire(import.meta.url) while the
// bundle loads. A bundler that leaves it empty in CommonJS output ships an index.js
// that throws before the action runs.
test("the committed bundle loads and exits cleanly outside a pull request", () => {
  const result = spawnSync(process.execPath, [BUNDLE_PATH], {
    encoding: "utf8",
    env: {
      GITHUB_EVENT_NAME: "push",
      HOME: mkdtempSync(join(tmpdir(), "zephyr-preview-action-bundle-")),
      PATH: process.env.PATH,
    },
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, NOT_A_PULL_REQUEST);
});

test("primary mode leaves a closed PR alone and drops stale cached deployments on an open PR", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "preview-cache-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const event = join(home, "event.json");
  const storage = join(home, ".zephyr", "storage");
  mkdirSync(storage, { recursive: true });
  const sha = "a".repeat(40);
  const ref = "feat/sky";
  const app = "host.orbit.fir";
  const startedAt = Date.now() - 1000;
  const snapshot = {
    application_uid: app,
    createdAt: startedAt - 1,
    git: { commit: sha, branch: ref },
    snapshot_id: "old",
    uid: { app_name: "host", repo: "orbit", org: "fir", build: 1 },
    version: "1.0.0",
    creator: { name: "clove" },
  };
  writeFileSync(
    join(storage, "old"),
    JSON.stringify({
      key: `ze-app-deploy-result:${app}`,
      value: { snapshot, urls: ["https://old.example.test"] },
    })
  );
  const calls = [];
  const comments = [];
  const server = createServer(async (req, res) => {
    calls.push(req.method);
    res.setHeader("content-type", "application/json");
    if (req.method === "PATCH") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
      }
      comments.push(JSON.parse(body).body);
    }
    if (req.url.includes("/pulls/")) {
      res.end(JSON.stringify({ state: "open", head: { sha } }));
    } else {
      res.end(
        JSON.stringify([
          {
            id: 17,
            created_at: "2026-01-01T00:00:00Z",
            body: "<!-- zephyr-preview-environments --> https://old.example.test",
          },
        ])
      );
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const run = async (action) => {
    writeFileSync(
      event,
      JSON.stringify({
        action,
        pull_request: { head: { sha, ref }, number: 42 },
      })
    );
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [BUNDLE_PATH],
      {
        env: {
          HOME: home,
          PATH: process.env.PATH,
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_EVENT_PATH: event,
          GITHUB_REPOSITORY: "fir/orbit",
          GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
          INPUT_GITHUB_TOKEN: "local-only",
          INPUT_PRIMARY_APPLICATION_UID: app,
          INPUT_PRIMARY_TAG: "eph-pr-42",
          INPUT_PRIMARY_TAG_ID: "tag-42",
          INPUT_PRIMARY_TAG_URL: "https://tag.example.test",
          INPUT_PRIMARY_BUILD_STARTED_AT: String(startedAt),
        },
      }
    );
    assert.ok(stdout.includes("primary_preview_error"), stdout);
  };
  await run("closed");
  assert.deepEqual(calls, []);
  await run("synchronize");
  assert.equal(comments.length, 1);
  assert.ok(comments[0].includes("Unavailable"));
  assert.ok(!comments[0].includes("old.example.test"));
  assert.ok(!comments[0].includes("diagnosis only"));
});
