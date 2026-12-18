export class ApplyError extends Error {
  status: number;
  code: string;
  constructor(message: string, status?: number, code?: string);
}

export type ScannedField = {
  index: number;
  kind: string;
  label: string;
  name: string;
  autocomplete: string;
  required: boolean;
  value: string | boolean;
  options?: { value: string; label: string }[];
  unsupported?: boolean;
  combobox?: boolean;
  rect: { x: number; y: number; w: number; h: number };
};

export type ScanResult = {
  fields: ScannedField[];
  submit: string | null;
  title: string;
  url: string;
  viewport: { w: number; h: number };
  rootSelector?: string | null;
};

export type SubmitOutcome = { url: string; text: string; invalid: string[] };
export type SubmitClassification = {
  outcome: "submitted" | "blocked" | "unconfirmed";
  message: string;
};

export type VerifyFillResult = {
  mismatches: string[];
  requiredEmpty: string[];
  unverified: string[];
  filesMissing: string[];
};

export type FillIssue = {
  code: "fill-mismatch" | "required-empty" | "fill-unverified" | "file-missing";
  message: string;
  field?: string;
};

export type ApplyEntry = {
  frameSrc: string | null;
  href: string | null;
  hasControl: boolean;
  kind?: "easy_apply" | "company_site" | "apply" | null;
};

export type ApplyGate = {
  needsLogin: boolean;
  reason: string | null;
  url: string;
};

export type ApplyControlKind = "easy_apply" | "company_site" | "apply" | null;

export function scanApplicationForm(maxFields: number, rootSelector?: string | null): ScanResult;
export function findEasyApplyModal(): string | null;
export function findEasyApplyAdvance(): { kind: "next" | "review" | null; label: string | null };
export function detectApplyGate(): ApplyGate;
export function findApplyEntry(): ApplyEntry;
export function readSubmitOutcome(): SubmitOutcome;
export function isApplyLoginGateUrl(url: string): boolean;
export function classifyApplyControl(p?: {
  text?: string;
  ariaLabel?: string;
  href?: string;
  className?: string;
}): ApplyControlKind;
export function assertHttpUrl(url: string): string;
export function fieldStableKey(f: { kind?: string; name?: string; label?: string }): string;
export function intendedByIndex(
  fields: Array<{ index: number; kind?: string; name?: string; label?: string }>,
  intendedByKey: Record<string, string>,
): Record<string, string>;
export function pickComboboxOption(optionTexts: string[], value: string): number;
export function isResumeLabel(label: string | undefined): boolean;
export function verifyFill(
  fields: Array<{
    index: number;
    kind: string;
    label: string;
    name?: string;
    required?: boolean;
    combobox?: boolean;
    options?: { value: string; label: string }[];
  }>,
  answers: Record<string, string>,
  opts?: { onlyAttempted?: boolean },
): VerifyFillResult;
export function listOpenComboboxOptions(): string[];
export function clickComboboxOption(index: number): boolean;
export function openCombobox(selector: string): boolean;
export function matchProfileValue(
  field: {
    kind: string;
    label?: string;
    name?: string;
    autocomplete?: string;
    options?: { value: string; label: string }[];
  },
  profile: Record<string, any>,
): string;
export function classifySubmitOutcome(p: {
  before: string;
  outcome: SubmitOutcome;
}): SubmitClassification;
export function applyFieldValue(
  selector: string,
  kind: string,
  value: string | boolean,
): { ok: boolean; reason?: string };
export function focusFieldElement(selector: string): boolean;
export function clickElement(selector: string): boolean;
export function attachFile(
  selector: string,
  name: string,
  mime: string,
  b64: string,
): { ok: boolean; reason?: string; method?: string };
