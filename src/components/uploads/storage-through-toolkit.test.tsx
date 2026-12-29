import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { FilesView } from "@/components/files/files-view";
import { ToolkitCard } from "@/components/settings/toolkit-card";
import { ConnectToolkitForm } from "@/components/onboarding/connect-toolkit-form";
import { actionOf, answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LibraryView } from "@/components/library/library-view";
import { emptyLibrary } from "@/test/library";

// Files are brought in on the Library page; it starts empty here.
beforeEach(() => emptyLibrary());

/** Files go to the toolkit's own storage: the toolkit is the only thing a team connects. */

function connect(baseUrl = "https://toolkit.example", apiKey = "secret") {
  fireEvent.change(screen.getByLabelText("Toolkit address"), { target: { value: baseUrl } });
  fireEvent.change(screen.getByLabelText("API key"), { target: { value: apiKey } });
  fireEvent.click(screen.getByRole("button", { name: "Test and connect" }));
}

describe("connecting a toolkit", () => {
  test("a working fork is all there is to set up", async () => {
    actionOf(api.integrations.toolkitConnections.connect).mockResolvedValue({
      ok: true,
      buildNumber: "210",
    });
    renderInApp(<ConnectToolkitForm organizationId="team_1" />);
    expect(screen.queryByLabelText(/bucket/i)).toBeNull();
    expect(screen.queryByLabelText(/secret access key/i)).toBeNull();
    connect();
    expect(await screen.findByText("Connected")).toBeTruthy();
    expect(screen.getByText(/nothing else to connect/)).toBeTruthy();
    expect(actionOf(api.integrations.toolkitConnections.connect)).toHaveBeenCalledWith({
      organizationId: "team_1",
      baseUrl: "https://toolkit.example",
      apiKey: "secret",
    });
  });

  test("Stephen's original toolkit gets the steps to switch to the fork", async () => {
    actionOf(api.integrations.toolkitConnections.connect).mockResolvedValue({
      ok: false,
      reason: "not_fork",
      detail: "original",
    });
    renderInApp(<ConnectToolkitForm organizationId="team_1" />);
    connect();
    expect(await screen.findByText("This is the original NCA Toolkit")).toBeTruthy();
    const link = screen.getByRole("link", { name: /hamchowderr\/no-code-architects-toolkit/ });
    expect(link.getAttribute("href")).toBe(
      "https://github.com/hamchowderr/no-code-architects-toolkit",
    );
    expect(screen.getByText(/Keep API_KEY and every S3_ setting/)).toBeTruthy();
    expect(screen.getByText(/Redeploy/)).toBeTruthy();
  });

  test("a toolkit whose bucket is broken says what the toolkit reported", async () => {
    actionOf(api.integrations.toolkitConnections.connect).mockResolvedValue({
      ok: false,
      reason: "storage",
      detail:
        "The toolkit's storage is not working: The bucket set on this toolkit does not exist.",
    });
    renderInApp(<ConnectToolkitForm organizationId="team_1" />);
    connect();
    expect(await screen.findByText("Your toolkit's storage is not working")).toBeTruthy();
    expect(screen.getByTestId("storage-detail").textContent).toContain("does not exist");
  });
});

describe("before a toolkit is connected", () => {
  test("Uploads points to the toolkit, with no storage form", () => {
    answerQuery(api.library.storage.get, null);
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<LibraryView />);
    expect(screen.getByText(/go to your toolkit's own storage/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to your toolkit" }).getAttribute("href")).toBe("/");
    expect(screen.queryByLabelText(/bucket/i)).toBeNull();
    expect(screen.queryByText(/Connect your storage/)).toBeNull();
  });

  test("Files points to the toolkit too", () => {
    answerQuery(api.library.storage.get, null);
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<FilesView />);
    expect(screen.getByRole("link", { name: "Go to your toolkit" })).toBeTruthy();
  });
});

describe("once connected", () => {
  test("Files opens on the team's own files, never the shared bucket's name", async () => {
    answerQuery(api.library.storage.get, {
      bucket: "takewon",
      publicUrl: null,
      baseUrl: "https://toolkit.example",
    });
    answerQuery(api.library.storage.listUploads, []);
    answerQuery(api.library.files.detailsIn, []);
    // Nothing read yet, so the folder is read from the bucket.
    answerQuery(api.library.files.savedListing, null);
    actionOf(api.library.files.list).mockResolvedValue({
      bucket: "takewon",
      folders: [{ key: "Finished/", name: "Finished" }],
      files: [],
      next: null,
    });
    renderInApp(<FilesView />);
    expect(await screen.findByRole("button", { name: "Your files" })).toBeTruthy();
    expect(await screen.findByText("Finished")).toBeTruthy();
    expect(actionOf(api.library.files.list)).toHaveBeenCalledWith({
      organizationId: expect.any(String),
      prefix: "",
    });
    expect(screen.queryByText("takewon")).toBeNull();
  });

  test("the Library offers uploads without the shared bucket's name or a way to change storage", async () => {
    answerQuery(api.library.storage.get, {
      bucket: "takewon",
      publicUrl: null,
      baseUrl: "https://toolkit.example",
    });
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<LibraryView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Choose files" })).toBeTruthy());
    // An empty Library offers uploads once, in its drop area, not again at the top.
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.queryByText(/takewon/)).toBeNull();
    expect(screen.queryByText("Change storage")).toBeNull();
  });

  test("Settings, not Home, shows where files are kept", () => {
    answerQuery(api.integrations.toolkitConnections.offersOurs, true);
    answerQuery(api.team.teamSettings.get, {
      canEdit: true,
      maxParallelJobs: 2,
      mostAllowed: 20,
      stepRetries: 3,
      mostRetries: 10,
      aiLimit: null,
      aiLimitRange: { min: 0.05, max: 100 },
      clearInBetweenDays: null,
      clearInBetweenRange: { min: 1, max: 365, usual: 30 },
      brand: null,
      music: null,
    });
    answerQuery(api.integrations.toolkitConnections.list, [
      {
        _id: "c1",
        ours: false,
        baseUrl: "https://toolkit.example",
        apiKeyHint: "1234",
        status: "ok",
        buildNumber: "210",
        bucket: "takewon",
        lastCheckedAt: 0,
        lastError: null,
      },
    ]);
    renderInApp(<ToolkitCard />);
    expect(screen.getByText("Files Go To")).toBeTruthy();
    expect(screen.getByText("The takewon bucket")).toBeTruthy();
  });
});
