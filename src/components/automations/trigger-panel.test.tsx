import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { TriggerPanel } from "./trigger-panel";

describe("the Webhook trigger panel", () => {
  test("explains the address in plain words, with no placeholders to type", () => {
    renderInApp(
      <TriggerPanel
        trigger={{ kind: "webhook" }}
        onChange={vi.fn()}
        automationId="auto1"
        hookToken="secret"
      />,
    );
    expect(screen.getByText(/Send a POST here to start a run/)).toBeTruthy();
    expect(screen.getByText(/Anything else you send is kept with the run/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("{{");
    expect(document.body.textContent).not.toContain("trigger.body");
  });
});

describe("the Webhook trigger's example and test call", () => {
  const panel = () =>
    renderInApp(
      <TriggerPanel
        trigger={{ kind: "webhook" }}
        onChange={vi.fn()}
        automationId="auto1"
        hookToken="secret"
      />,
    );

  test("shows a curl call to its own address and how to call it from n8n", () => {
    panel();
    const example = screen.getByLabelText("Example Call");
    expect(example.textContent).toContain("curl -X POST");
    expect(example.textContent).toContain("/automations/hook?id=auto1&token=secret");
    expect(example.textContent).toContain("file_url");
    expect(screen.getByText(/add an HTTP Request node/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /through MCP/ }).getAttribute("href")).toBe(
      "/settings/integrations?tab=ai-apps",
    );
    expect(screen.getByRole("link", { name: /webhook reference/i }).getAttribute("href")).toMatch(
      /docs\/webhooks\.md$/,
    );
  });

  test("sends a test call with the typed body and links to its run", async () => {
    const send = mutationOf(api.automations.hooks.sendTestCall);
    send.mockResolvedValueOnce("run9");
    const user = userEvent.setup();
    panel();
    const body = screen.getByLabelText("Test Call");
    await user.clear(body);
    fireEvent.change(body, { target: { value: '{"file_url": "https://files.example/a.mp4"}' } });
    await user.click(screen.getByRole("button", { name: "Send test call" }));
    expect(send).toHaveBeenCalledWith({
      automationId: "auto1",
      body: { file_url: "https://files.example/a.mp4" },
    });
    expect(
      (await screen.findByRole("link", { name: /See the test run/ })).getAttribute("href"),
    ).toBe("/automations/auto1/runs/run9");
  });

  test("says what is wrong when the body is not JSON, and sends nothing", async () => {
    const send = mutationOf(api.automations.hooks.sendTestCall);
    send.mockClear();
    const user = userEvent.setup();
    panel();
    fireEvent.change(screen.getByLabelText("Test Call"), { target: { value: "{file_url:" } });
    await user.click(screen.getByRole("button", { name: "Send test call" }));
    expect(screen.getByText(/This is not JSON yet/)).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("the Watched folder trigger panel", () => {
  const folderTrigger = {
    kind: "folder" as const,
    prefix: "incoming/",
    fileType: "video" as const,
  };

  test("shows the folder by name and has nothing to type", () => {
    answerQuery(api.library.storage.get, { bucket: "salt-house", publicUrl: null, baseUrl: "" });
    renderInApp(
      <TriggerPanel trigger={folderTrigger} onChange={vi.fn()} automationId="a" hookToken="t" />,
    );
    expect(screen.getByText("incoming")).toBeTruthy();
    expect(screen.getByText("Your files/incoming/")).toBeTruthy();
    // The bucket is the toolkit's, shared with other teams; its name is never shown.
    expect(document.body.textContent).not.toContain("salt-house");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("can wait for each creator's takes instead of single files", async () => {
    answerQuery(api.library.storage.get, { bucket: "salt-house", publicUrl: null, baseUrl: "" });
    const onChange = vi.fn();
    const { rerender } = renderInApp(
      <TriggerPanel
        trigger={{ ...folderTrigger, fileType: "any" }}
        onChange={onChange}
        automationId="a"
        hookToken="t"
      />,
    );
    expect(screen.getByRole("combobox", { name: "What lands there" })).toHaveTextContent(
      "Single files",
    );
    expect(screen.getByRole("combobox", { name: "Which files" })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "What lands there" }));
    await user.click(await screen.findByRole("option", { name: "A folder for each creator" }));
    expect(onChange).toHaveBeenCalledWith({ ...folderTrigger, layout: "creators" });

    const creators = { ...folderTrigger, layout: "creators" as const };
    rerender(
      <TriggerPanel trigger={creators} onChange={onChange} automationId="a" hookToken="t" />,
    );
    expect(screen.getByText(/each creator has a folder with hooks, body/)).toBeTruthy();
    expect(screen.getByText(/one run starts with all their takes/)).toBeTruthy();
    // Takes are always videos, so there is no file type to pick.
    expect(screen.queryByRole("combobox", { name: "Which files" })).toBeNull();

    await user.click(screen.getByRole("combobox", { name: "What lands there" }));
    await user.click(await screen.findByRole("option", { name: "Single files" }));
    expect(onChange).toHaveBeenLastCalledWith(folderTrigger);
  });

  test("picks a folder from the team's files", async () => {
    answerQuery(api.library.storage.get, { bucket: "salt-house", publicUrl: null, baseUrl: "" });
    actionOf(api.library.files.folders).mockImplementation(async (args: { prefix: string }) =>
      args.prefix === ""
        ? [
            { key: "incoming/", name: "incoming" },
            { key: "podcast/", name: "podcast" },
          ]
        : args.prefix === "podcast/"
          ? [{ key: "podcast/raw/", name: "raw" }]
          : [],
    );
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel trigger={folderTrigger} onChange={onChange} automationId="a" hookToken="t" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Folder" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Your files$/ }));
    fireEvent.click(await screen.findByRole("button", { name: "podcast" }));
    fireEvent.click(await screen.findByRole("button", { name: "raw" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Watch raw" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Watch raw" }));
    expect(onChange).toHaveBeenCalledWith({ ...folderTrigger, prefix: "podcast/raw/" });
  });

  test("can watch all of the team's files", async () => {
    answerQuery(api.library.storage.get, { bucket: "salt-house", publicUrl: null, baseUrl: "" });
    actionOf(api.library.files.folders).mockResolvedValue([]);
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel trigger={folderTrigger} onChange={onChange} automationId="a" hookToken="t" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Folder" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Your files$/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Watch all your files" }));
    expect(onChange).toHaveBeenCalledWith({ ...folderTrigger, prefix: "" });
  });

  test("makes a new folder and opens it", async () => {
    answerQuery(api.library.storage.get, { bucket: "salt-house", publicUrl: null, baseUrl: "" });
    actionOf(api.library.files.folders).mockResolvedValue([]);
    actionOf(api.library.files.createFolder).mockResolvedValue("incoming/clips/");
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel trigger={folderTrigger} onChange={onChange} automationId="a" hookToken="t" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Folder" }));
    fireEvent.click(await screen.findByRole("button", { name: "New folder in incoming" }));
    fireEvent.change(screen.getByLabelText("New folder name"), { target: { value: "clips" } });
    fireEvent.click(screen.getByRole("button", { name: "Make it" }));
    fireEvent.click(await screen.findByRole("button", { name: "Watch clips" }));
    expect(actionOf(api.library.files.createFolder)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      prefix: "incoming/",
      name: "clips",
    });
    expect(onChange).toHaveBeenCalledWith({ ...folderTrigger, prefix: "incoming/clips/" });
  });

  test("sends people to connect their toolkit when there is no storage", () => {
    answerQuery(api.library.storage.get, null);
    renderInApp(
      <TriggerPanel trigger={folderTrigger} onChange={vi.fn()} automationId="a" hookToken="t" />,
    );
    expect(screen.getByRole("link", { name: "Connect your toolkit" }).getAttribute("href")).toBe(
      "/",
    );
  });
});

describe("the project slot trigger panel", () => {
  test("picks which slots and the status they move to", async () => {
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel
        trigger={{ kind: "slot", status: "approved", slotKind: "any" }}
        onChange={onChange}
        automationId="a"
        hookToken="t"
      />,
    );
    expect(screen.getByText("Any slot")).toBeTruthy();
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.getByText(/fill the project's empty slots/)).toBeTruthy();
  });
});

describe("the Schedule trigger panel", () => {
  const every = (minutes: number) => ({
    kind: "schedule" as const,
    schedule: { mode: "interval" as const, minutes },
  });

  test("shows both ways side by side, with the picked one checked", () => {
    renderInApp(
      <TriggerPanel trigger={every(60)} onChange={vi.fn()} automationId="a" hookToken="t" />,
    );
    const often = screen.getByRole("radiogroup", { name: "How often" });
    expect(
      within(often).getByRole("radio", { name: "On repeat" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      within(often).getByRole("radio", { name: "Every day" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.getByText("Runs every hour.")).toBeTruthy();
  });

  test("changes the unit without changing the count", () => {
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel trigger={every(120)} onChange={onChange} automationId="a" hookToken="t" />,
    );
    expect(screen.getByText("Runs every 2 hours.")).toBeTruthy();
    const unit = screen.getByRole("radiogroup", { name: "Unit" });
    fireEvent.click(within(unit).getByRole("radio", { name: "Minutes" }));
    expect(onChange).toHaveBeenCalledWith(every(2));
  });

  test("switches to every day at 9:00 in the person's own time zone", () => {
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel trigger={every(60)} onChange={onChange} automationId="a" hookToken="t" />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Every day" }));
    expect(onChange).toHaveBeenCalledWith({
      kind: "schedule",
      schedule: {
        mode: "daily",
        time: "09:00",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      },
    });
  });

  test("picks the time zone by city from a search", async () => {
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel
        trigger={{
          kind: "schedule",
          schedule: { mode: "daily", time: "09:00", timeZone: "UTC" },
        }}
        onChange={onChange}
        automationId="a"
        hookToken="t"
      />,
    );
    expect(screen.getByText("Runs every day at 9:00 AM, UTC time.")).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: "Time zone" }));
    fireEvent.change(await screen.findByLabelText("Search time zones"), {
      target: { value: "new york" },
    });
    fireEvent.click(await screen.findByRole("option", { name: /New York/ }));
    expect(onChange).toHaveBeenCalledWith({
      kind: "schedule",
      schedule: { mode: "daily", time: "09:00", timeZone: "America/New_York" },
    });
  });
});

describe("the What starts it list", () => {
  test("gives every choice its icon and one plain line", async () => {
    renderInApp(
      <TriggerPanel
        trigger={{ kind: "manual" }}
        onChange={vi.fn()}
        automationId="a"
        hookToken="t"
      />,
    );
    fireEvent.click(screen.getByRole("combobox", { name: "What starts it" }));
    const schedule = await screen.findByRole("option", { name: /Schedule/ });
    expect(schedule.textContent).toContain("Every so often, or each day at a set time");
    expect(schedule.querySelector("svg")).toBeTruthy();
  });
});

describe("the New upload trigger panel", () => {
  test("says files come in through the Library", () => {
    const { rerender } = renderInApp(
      <TriggerPanel
        trigger={{ kind: "upload", fileType: "video" }}
        onChange={vi.fn()}
        automationId="a"
        hookToken="t"
      />,
    );
    expect(
      screen.getByText("Each matching file added to the Library starts a run on that file."),
    ).toBeTruthy();
    rerender(
      <TriggerPanel
        trigger={{ kind: "upload", fileType: "video", ask: true }}
        onChange={vi.fn()}
        automationId="a"
        hookToken="t"
      />,
    );
    expect(
      screen.getByText("Each matching file added to the Library offers it on that file's page."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: "What starts it" }));
    expect(
      screen.getByText(
        "When a file comes into the Library, from here, Zoom, Teams, Meet or a drive",
      ),
    ).toBeTruthy();
  });
});

describe("the upload trigger's sources", () => {
  test("names each recording app, connected or with a link to connect it", () => {
    answerQuery(api.integrations.zoom.forTeam, {
      ready: true,
      wholeAccount: null,
      me: { zoomName: "Olu" },
    });
    answerQuery(api.integrations.googleMeet.forTeam, { ready: true, me: null });
    answerQuery(api.integrations.microsoft.forTeam, { ready: true, me: null });
    answerQuery(api.integrations.dropbox.forTeam, { ready: false, me: null });
    answerQuery(api.integrations.googleDrive.forTeam, { ready: true, me: null });
    answerQuery(api.integrations.oneDrive.forTeam, { ready: true, me: null });
    renderInApp(
      <TriggerPanel
        trigger={{ kind: "upload", fileType: "video" }}
        onChange={vi.fn()}
        automationId="a"
        hookToken="t"
      />,
    );
    const list = screen.getByRole("list", { name: "Where uploads come from" });
    const row = (name: string) => within(list).getByText(name).closest("li") as HTMLElement;
    expect(within(row("Zoom")).getByText("Connected")).toBeTruthy();
    expect(within(row("Zoom")).queryByRole("link")).toBeNull();
    expect(
      within(row("Microsoft Teams"))
        .getByRole("link", { name: "Connect Microsoft Teams" })
        .getAttribute("href"),
    ).toBe("/settings/integrations/microsoft");
    expect(
      within(row("Google Drive"))
        .getByRole("link", { name: "Connect Google Drive" })
        .getAttribute("href"),
    ).toBe("/settings/integrations/google-drive");
    expect(within(row("Google Meet")).getByRole("link")).toBeTruthy();
    expect(within(row("OneDrive")).getByRole("link")).toBeTruthy();
    expect(within(row("Dropbox")).getByText("Not set up on this dashboard")).toBeTruthy();
  });
});

describe("the upload trigger's rules", () => {
  const panel = (trigger: Parameters<typeof TriggerPanel>[0]["trigger"]) => {
    const onChange = vi.fn();
    renderInApp(
      <TriggerPanel trigger={trigger} onChange={onChange} automationId="mine" hookToken="t" />,
    );
    return onChange;
  };

  test("names another automation on every upload and asks for a rule", () => {
    answerQuery(api.automations.automations.runOnUpload, [
      { _id: "mine", name: "Lesson recap", fileTypes: ["video"], everyUpload: true },
      { _id: "other", name: "Coaching Session Pack", fileTypes: ["any"], everyUpload: true },
      { _id: "ruled", name: "Shorts", fileTypes: ["video"], everyUpload: false },
    ]);
    panel({ kind: "upload", fileType: "video" });
    const shared = screen.getByRole("region", { name: "Other automations on these uploads" });
    expect(within(shared).getByText("Another automation runs on every upload")).toBeTruthy();
    expect(
      within(shared)
        .getByRole("link", { name: "Change Coaching Session Pack" })
        .getAttribute("href"),
    ).toBe("/automations/other");
    expect(within(shared).queryByText("Shorts")).toBeNull();
    expect(within(shared).queryByText("Lesson recap")).toBeNull();
  });

  test("says nothing when no other automation takes the same uploads", () => {
    answerQuery(api.automations.automations.runOnUpload, [
      { _id: "other", name: "Audiograms", fileTypes: ["audio"], everyUpload: true },
    ]);
    panel({ kind: "upload", fileType: "video" });
    expect(screen.queryByRole("region", { name: "Other automations on these uploads" })).toBeNull();
  });

  test("keeps the place and the words picked", async () => {
    answerQuery(api.automations.automations.runOnUpload, []);
    const user = userEvent.setup();
    const onChange = panel({ kind: "upload", fileType: "video" });
    await user.click(screen.getByRole("combobox", { name: "Only uploads from" }));
    await user.click(screen.getByRole("option", { name: "Zoom" }));
    expect(onChange).toHaveBeenLastCalledWith({ kind: "upload", fileType: "video", from: "zoom" });
    fireEvent.change(screen.getByLabelText("Only file names with"), {
      target: { value: "call, coaching," },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      kind: "upload",
      fileType: "video",
      nameHas: ["call", "coaching"],
    });
  });
});
