import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isFreehireHost,
  isFreehireJob,
  isLinkedInHost,
  isSafePublicHttpUrl,
  jdFetchUrlForJob,
  resolveFreehirePostingUrl,
} from "../freehire-jd.mjs";

describe("freehire JD URL helpers", () => {
  it("detects freehire hosts and jobs", () => {
    assert.equal(isFreehireHost("https://freehire.me/api/v1/go/role"), true);
    assert.equal(isFreehireHost("https://jobs.ashbyhq.com/acme/1"), false);
    assert.equal(
      isFreehireJob({
        url: "https://www.adzuna.co.uk/jobs/details/1",
        externalIds: { freehireSlug: "role" },
      }),
      true,
    );
    assert.equal(isLinkedInHost("https://www.linkedin.com/jobs/view/1"), true);
    assert.equal(isSafePublicHttpUrl("http://127.0.0.1/x"), false);
    assert.equal(isSafePublicHttpUrl("https://jobs.lever.co/acme/1"), true);
  });

  it("follows a freehire go redirect to the employer URL", async () => {
    const employer = "https://jobs.ashbyhq.com/acme/role-1";
    const resolved = await resolveFreehirePostingUrl(
      "https://freehire.me/api/v1/go/role-1",
      {
        fetchImpl: async (url) => {
          assert.equal(url, "https://freehire.me/api/v1/go/role-1");
          return {
            status: 302,
            headers: { get: (name) => (name === "location" ? employer : null) },
            body: { cancel: async () => {} },
          };
        },
      },
    );
    assert.equal(resolved, employer);
  });

  it("does not treat freehire description pages as the JD URL", async () => {
    const start = "https://freehire.me/jobs/role-1";
    const resolved = await resolveFreehirePostingUrl(start, {
      fetchImpl: async () => ({
        status: 200,
        headers: { get: () => null },
        body: { cancel: async () => {} },
      }),
    });
    assert.equal(resolved, start);
  });

  it("leaves employer URLs unchanged", async () => {
    const url = "https://job-boards.greenhouse.io/acme/jobs/1";
    assert.equal(await jdFetchUrlForJob({ url }), url);
  });
});
