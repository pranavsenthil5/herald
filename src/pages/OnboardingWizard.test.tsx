import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyProfile } from "../api";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  portals: vi.fn(),
  environment: vi.fn(),
  aiSettings: vi.fn(),
  updateProfile: vi.fn(),
  updateFilters: vi.fn(),
  updateAiSettings: vi.fn(),
  importPortals: vi.fn(),
  setOnboardingStep: vi.fn(),
  completeOnboarding: vi.fn(),
  importData: vi.fn(),
  cvs: vi.fn(),
}));

vi.mock("@/api", async (orig) => {
  const actual = await orig<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { OnboardingWizard } from "./OnboardingWizard";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.profile.mockResolvedValue({ profile: emptyProfile(), onboardingCompleted: false, onboardingStep: 0 });
  mocks.portals.mockResolvedValue({ tracked_companies: [], job_boards: [] });
  mocks.environment.mockResolvedValue({
    ok: true,
    checks: [{ id: "node", label: "Node", severity: "required", ok: true, detail: "ok" }],
  });
  mocks.aiSettings.mockResolvedValue({
    provider: "chatgpt",
    model: "gpt-4.1-mini",
    baseUrl: "https://api.openai.com/v1",
    hasKey: false,
  });
  mocks.setOnboardingStep.mockResolvedValue({});
  mocks.cvs.mockResolvedValue({ cvs: [] });
  mocks.updateProfile.mockImplementation(async (p) => ({
    profile: p,
    onboardingCompleted: false,
  }));
  mocks.updateFilters.mockResolvedValue({});
  mocks.updateAiSettings.mockResolvedValue({
    model: "gpt-4.1-mini",
    baseUrl: "https://api.openai.com/v1",
    hasKey: true,
  });
  mocks.importPortals.mockResolvedValue({
    counts: { tracked_companies: { total: 2 }, job_boards: { total: 1 } },
  });
});

describe("OnboardingWizard", () => {
  it("restores a backup from Welcome before the system check", async () => {
    const user = userEvent.setup();
    const onRestored = vi.fn();
    const result = { ui: { "px.theme": "dark" }, recoveryPath: "/backup.heraldbackup" };
    mocks.importData.mockResolvedValue(result);
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={onRestored} />);
    const file = new File(["backup"], "transfer.heraldbackup");

    expect(screen.getByRole("button", { name: /restore from backup/i })).toBeEnabled();
    await user.upload(screen.getByLabelText("Herald backup file"), file);
    expect(await screen.findByRole("dialog")).toHaveTextContent(/replaces the job-search data/i);
    expect(mocks.importData).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /^restore backup$/i }));

    await waitFor(() => expect(onRestored).toHaveBeenCalledWith(result));
    expect(mocks.importData).toHaveBeenCalledWith(file, expect.any(Object));
    expect(mocks.setOnboardingStep).not.toHaveBeenCalled();
    expect(mocks.completeOnboarding).not.toHaveBeenCalled();
  });

  it("blocks continue until required system checks pass", async () => {
    const user = userEvent.setup();
    mocks.environment.mockResolvedValue({
      ok: false,
      checks: [{ id: "node", label: "Node", severity: "required", ok: false, detail: "missing" }],
    });
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /get started/i }));
    expect(await screen.findByText(/system check/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/install the required tools/i);
    expect(screen.queryByText(/add your cv/i)).toBeNull();
  });

  it("allows continue when only optional Obscura is missing", async () => {
    const user = userEvent.setup();
    mocks.environment.mockResolvedValue({
      ok: true,
      checks: [
        { id: "node", label: "Node", severity: "required", ok: true, detail: "ok" },
        {
          id: "obscura",
          label: "Obscura (optional)",
          severity: "optional",
          ok: false,
          detail: "Obscura not found",
        },
      ],
    });
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /get started/i }));
    expect(await screen.findByText(/system check/i)).toBeTruthy();
    expect(screen.getByText("Obscura (optional)")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByText(/add your cv/i)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("rechecks the environment when Refresh is clicked", async () => {
    const user = userEvent.setup();
    mocks.environment
      .mockResolvedValueOnce({
        ok: false,
        checks: [{ id: "node", label: "Node", severity: "required", ok: false, detail: "missing" }],
      })
      .mockResolvedValueOnce({
        ok: true,
        checks: [{ id: "node", label: "Node", severity: "required", ok: true, detail: "Node 22.13.0" }],
      });
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /get started/i }));
    expect(await screen.findByText(/system check/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/install the required tools/i);

    await user.click(screen.getByRole("button", { name: /^refresh$/i }));
    await waitFor(() => expect(mocks.environment).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Node 22\.13\.0/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByText(/add your cv/i)).toBeTruthy();
  });

  it("blocks empty about-you and saves when filled", async () => {
    const user = userEvent.setup();
    mocks.profile.mockResolvedValue({
      profile: emptyProfile(),
      onboardingCompleted: false,
      onboardingStep: 3,
    });
    mocks.cvs.mockResolvedValue({
      cvs: [{ id: "1", label: "Resume.pdf", isDefault: true }],
    });
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={vi.fn()} />);
    expect(await screen.findByLabelText(/first name/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/first name is required/i);

    await user.type(screen.getByLabelText(/first name/i), "Ada");
    await user.type(screen.getByLabelText(/last name/i), "Lovelace");
    await user.type(screen.getByLabelText(/^email$/i), "ada@example.com");
    await user.type(screen.getByLabelText(/phone/i), "555-0100");
    await user.type(screen.getByLabelText(/where are you based/i), "London");
    await user.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalled());
    expect(mocks.updateProfile.mock.calls[0][0].firstName).toBe("Ada");
    expect(await screen.findByText(/work authorization/i)).toBeTruthy();
  });

  it("resumes at the saved step", async () => {
    mocks.profile.mockResolvedValue({
      profile: emptyProfile(),
      onboardingCompleted: false,
      onboardingStep: 3,
    });
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={vi.fn()} />);
    expect(await screen.findByLabelText(/first name/i)).toBeTruthy();
  });

  it("finishes with the chosen follow-ups", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    mocks.profile.mockResolvedValue({
      profile: emptyProfile(),
      onboardingCompleted: false,
      onboardingStep: 9,
    });
    mocks.completeOnboarding.mockResolvedValue({ profile: emptyProfile(), onboardingCompleted: true });
    render(<OnboardingWizard onComplete={onComplete} onRestored={vi.fn()} />);
    await user.click(await screen.findByRole("checkbox", { name: /show me around/i }));
    await user.click(screen.getByRole("button", { name: /enter herald/i }));
    await waitFor(() =>
      expect(onComplete).toHaveBeenCalledWith(expect.anything(), { startTour: false, startScan: true }),
    );
  });

  it("does not offer skip on gated steps", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} onRestored={vi.fn()} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: /get started/i }));
    expect(await screen.findByText(/system check/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^skip$/i })).toBeNull();
  });
});
