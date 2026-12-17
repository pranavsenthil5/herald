import { test, expect } from "./support/fixtures.mjs";

const stream = (delta, reason = "stop") => ({ contentType: "text/event-stream", raw:
  `data: ${JSON.stringify({ choices: [{ delta, finish_reason: reason }] })}\n\ndata: [DONE]\n\n` });

async function assistant(request, provider, name, args) {
  let calls = 0;
  provider.route("POST", "/v1/chat/completions", ({ body, headers }) => {
    expect(headers.authorization).toBe("Bearer fixture-key");
    expect(body.tools.some(t => t.function.name === name)).toBe(true);
    calls++;
    return calls === 1
      ? stream({ tool_calls: [{ index: 0, id: "fixture-call", type: "function", function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls")
      : stream({ content: "Done with the requested action." });
  });
  await expect(await request.put("/api/ai/settings", { data: {
    provider: "chatgpt", apiKey: "fixture-key", baseUrl: provider.url + "/v1",
  } })).toBeOK();
}
async function send(page, message) {
  await page.goto("/#/pipeline/inbox");
  await page.getByRole("button", { name: "Open assistant", exact: true }).click();
  await page.getByLabel("Message the assistant").fill(message);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

test("H2: assistant navigation tools act on the connected browser", async ({ page, request, provider }) => {
  await assistant(request, provider, "navigate", { section: "profile", part: "answers" });
  await send(page, "Open my saved answers");
  await expect(page).toHaveURL(/#\/profile\/answers$/);
  await expect(page.getByRole("tab", { name: "Answers", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Done with the requested action.", { exact: true })).toBeVisible();
});

for (const save of [false, true]) {
  test(`H3: memory proposal ${save ? "persists after Save" : "dismissal leaves memory unchanged"}`, async ({ page, request, provider }) => {
    await assistant(request, provider, "propose_memory", { kind: "preference", key: "Working hours", value: "Prefer mornings" });
    await send(page, "Remember that I prefer mornings");
    const card = page.getByTestId("proposal-card");
    await expect(card).toContainText("Prefer mornings");
    const memory = async () => (await (await request.get("/api/assistant/memory")).json()).memories;
    expect(await memory()).toEqual([]);
    await card.getByRole("button", { name: save ? "Save" : "Not now", exact: true }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(async () => (await memory()).length).toBe(save ? 1 : 0);
    await page.goto("/#/profile/memory");
    await page.reload();
    if (save) await expect(page.getByRole("main")).toContainText("Prefer mornings");
    else await expect(page.getByRole("main")).not.toContainText("Prefer mornings");
  });
}
