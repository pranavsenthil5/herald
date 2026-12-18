import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyApplyControl,
  fieldStableKey,
  intendedByIndex,
  isApplyLoginGateUrl,
  isResumeLabel,
  pickComboboxOption,
} from "../../shared/apply-core.mjs";
import { normalizePlanAnswers } from "../apply-plan.mjs";

test("isApplyLoginGateUrl detects Google and LinkedIn auth walls", () => {
  assert.equal(isApplyLoginGateUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=x"), true);
  assert.equal(isApplyLoginGateUrl("https://www.linkedin.com/login"), true);
  assert.equal(isApplyLoginGateUrl("https://www.linkedin.com/checkpoint/lg/login"), true);
  assert.equal(isApplyLoginGateUrl("https://www.linkedin.com/jobs/view/123"), false);
  assert.equal(isApplyLoginGateUrl("https://boards.greenhouse.io/acme/jobs/1"), false);
  assert.equal(isApplyLoginGateUrl("not a url"), false);
});

test("classifyApplyControl prefers Easy Apply then company site", () => {
  assert.equal(classifyApplyControl({ text: "Easy Apply" }), "easy_apply");
  assert.equal(
    classifyApplyControl({ ariaLabel: "Easy Apply to Software Engineer", className: "jobs-apply-button" }),
    "easy_apply",
  );
  assert.equal(classifyApplyControl({ text: "Apply on company website" }), "company_site");
  assert.equal(
    classifyApplyControl({ text: "Apply", href: "https://boards.greenhouse.io/acme/jobs/1" }),
    "company_site",
  );
  assert.equal(classifyApplyControl({ text: "Apply now", href: "https://www.linkedin.com/jobs/view/1" }), "apply");
  assert.equal(classifyApplyControl({ text: "Save" }), null);
});


test("pickComboboxOption prefers exact match and rejects ambiguous substrings", () => {
  assert.equal(pickComboboxOption(["United States", "Australia"], "United States"), 0);
  assert.equal(pickComboboxOption(["United States", "Australia"], "US"), -1);
  assert.equal(pickComboboxOption(["Male", "Female"], "Male"), 0);
  assert.equal(pickComboboxOption(["Male", "Female"], "ale"), -1);
  assert.equal(pickComboboxOption(["Springfield, IL", "Chicago, IL"], "Springfield"), 0);
});

test("isResumeLabel recognises common résumé labels", () => {
  assert.equal(isResumeLabel("Resume"), true);
  assert.equal(isResumeLabel("Upload your CV"), true);
  assert.equal(isResumeLabel("Cover letter"), false);
  assert.equal(isResumeLabel("Portfolio PDF"), false);
});

test("intendedByIndex remaps stable keys after a rescan reshuffles indices", () => {
  const before = { kind: "email", name: "email", label: "Email", index: 2 };
  const intended = { [fieldStableKey(before)]: "ada@example.com" };
  const after = [
    { index: 0, kind: "text", name: "first", label: "First name" },
    { index: 5, kind: "email", name: "email", label: "Email" },
  ];
  assert.deepEqual(intendedByIndex(after, intended), { "5": "ada@example.com" });
});

test("normalizePlanAnswers coerces options and skips sensitive / bad values", () => {
  const fields = [
    { index: 0, kind: "text", label: "Full name", value: "", filled: false },
    {
      index: 1,
      kind: "select",
      label: "Country",
      options: [
        { value: "us", label: "United States" },
        { value: "ca", label: "Canada" },
      ],
      value: "",
      filled: false,
    },
    { index: 2, kind: "radio", label: "Gender / Sex", options: [{ value: "m", label: "Male" }], value: "", filled: false },
    { index: 3, kind: "email", label: "Email", value: "already@x.com", filled: true },
    { index: 4, kind: "file", label: "Resume", value: "", filled: false },
  ];
  const { answers, skipped } = normalizePlanAnswers(fields, {
    answers: {
      0: { value: "Ada Lovelace" },
      1: { value: "Canada" },
      2: { value: "Male" },
      3: { value: "other@x.com" },
      4: { value: "cv.pdf" },
      9: { value: "ghost" },
    },
  });
  assert.equal(answers["0"].value, "Ada Lovelace");
  assert.equal(answers["1"].value, "ca");
  assert.ok(!answers["2"]);
  assert.ok(skipped.some((s) => s.index === 2 && /sensitive/i.test(s.reason)));
  assert.ok(skipped.some((s) => s.index === 3 && /already filled/i.test(s.reason)));
  assert.ok(skipped.some((s) => s.index === 4 && /file/i.test(s.reason)));
  assert.ok(skipped.some((s) => s.index === 9));
});
