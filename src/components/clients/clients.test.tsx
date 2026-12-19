import { api } from "@convex/_generated/api";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { ClientPicker } from "@/components/automations/client-picker";
import { answerQuery, mutationOf, pushed, replaced } from "@/test/convex";
import { pick, renderInApp, TEAM } from "@/test/render";

import { ClientView } from "./client-view";
import { ClientsView } from "./clients-view";

const client = (over: Record<string, unknown> = {}) => ({
  _id: "k1",
  organizationId: TEAM.id,
  name: "Acme",
  brand: { color: "#FF0000" },
  music: [],
  teamBrand: { color: "#112233", font: "Team Font" },
  teamMusic: [],
  deliveryFolder: "",
  deliversTo: "Clients/Acme/",
  automations: [{ _id: "a1", name: "Weekly shorts", enabled: true }],
  projects: [],
  canDelete: true,
  ...over,
});

describe("the Clients list", () => {
  test("lists clients with what is done for them, and adds one", async () => {
    const user = userEvent.setup();
    answerQuery(api.team.clients.list, [
      { _id: "k1", name: "Acme", logo: null, color: "#FF0000", automations: 2, projects: 1 },
      { _id: "k2", name: "Bright Co", logo: null, color: null, automations: 0, projects: 0 },
    ]);
    const create = mutationOf(api.team.clients.create).mockResolvedValue("k3");
    renderInApp(<ClientsView />);
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/clients/k1");
    expect(within(rows[0]).getByText("1 project")).toBeInTheDocument();
    expect(within(rows[0]).getByText("2 automations")).toBeInTheDocument();
    expect(within(rows[1]).getByText("0 projects")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Client name"), "Carter Media");
    await user.click(screen.getByRole("button", { name: "Add client" }));
    expect(create).toHaveBeenCalledWith({ organizationId: TEAM.id, name: "Carter Media" });
    await waitFor(() =>
      expect(pushed).toHaveBeenCalledWith("/clients/k3", { transitionTypes: ["nav-forward"] }),
    );
  });

  test("explains clients when there are none", () => {
    answerQuery(api.team.clients.list, []);
    renderInApp(<ClientsView />);
    expect(screen.getByText(/No clients yet/)).toBeInTheDocument();
  });
});

describe("a client's page", () => {
  test("shows its projects, automations, and what its brand falls back to", () => {
    answerQuery(api.team.clients.get, client());
    answerQuery(api.storyboards.projects.list, []);
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<ClientView clientId={"k1" as never} />);
    expect(screen.getByLabelText("Client name")).toHaveValue("Acme");
    expect(screen.getByRole("link", { name: "New project" })).toHaveAttribute(
      "href",
      "/projects/new?client=k1",
    );
    const automations = screen.getByRole("region", { name: "Automations" });
    expect(within(automations).getByRole("link", { name: /Weekly shorts/ })).toHaveAttribute(
      "href",
      "/automations/a1",
    );
    expect(
      screen.getByText("Its own colour #FF0000. Everything else comes from your team's kit."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open brand kit" })).toHaveAttribute(
      "href",
      "/brand/clients/k1",
    );
    expect(screen.getByText("Clients/Acme/")).toBeInTheDocument();
  });

  test("a client with nothing of its own says it uses the team's kit", () => {
    answerQuery(api.team.clients.get, client({ brand: {} }));
    answerQuery(api.storyboards.projects.list, []);
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<ClientView clientId={"k1" as never} />);
    expect(
      screen.getByText("Nothing of its own yet, so its videos use your team's kit."),
    ).toBeInTheDocument();
  });

  test("sets a delivery folder, renames, and deletes", async () => {
    const user = userEvent.setup();
    answerQuery(api.team.clients.get, client());
    answerQuery(api.storyboards.projects.list, []);
    answerQuery(api.library.storage.listUploads, []);
    const setFolder = mutationOf(api.team.clients.setDeliveryFolder);
    const rename = mutationOf(api.team.clients.rename);
    const remove = mutationOf(api.team.clients.remove);
    renderInApp(<ClientView clientId={"k1" as never} />);

    const folder = screen.getByLabelText("Folder");
    await user.type(folder, "Deliveries/Acme");
    await user.click(
      within(screen.getByRole("region", { name: "Delivery folder" })).getByRole("button", {
        name: "Save",
      }),
    );
    expect(setFolder).toHaveBeenCalledWith({ clientId: "k1", folder: "Deliveries/Acme" });

    const name = screen.getByLabelText("Client name");
    await user.clear(name);
    await user.type(name, "Acme Studio{Enter}");
    expect(rename).toHaveBeenCalledWith({ clientId: "k1", name: "Acme Studio" });

    await user.click(screen.getByRole("button", { name: "Delete client" }));
    expect(screen.getByText(/Its projects and automations stay/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledWith({ clientId: "k1" });
    await waitFor(() => expect(replaced).toHaveBeenCalledWith("/clients", expect.anything()));
  });

  test("only owners and admins can delete a client", () => {
    answerQuery(api.team.clients.get, client({ canDelete: false }));
    answerQuery(api.storyboards.projects.list, []);
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<ClientView clientId={"k1" as never} />);
    expect(screen.queryByRole("button", { name: "Delete client" })).not.toBeInTheDocument();
  });
});

const picker = (over: Record<string, unknown> = {}) =>
  answerQuery(api.style.brandKits.picker, {
    canUseMine: true,
    you: "u-dev",
    people: [
      { userId: "u-dev", name: "Dev Patel" },
      { userId: "u-maya", name: "Maya Ortiz" },
    ],
    ...over,
  });

describe("picking who an automation is for", () => {
  test("is hidden on a team of one with no clients, where there is only the team's kit", () => {
    answerQuery(api.team.clients.list, []);
    picker({ canUseMine: false });
    renderInApp(<ClientPicker automationId={"a1" as never} clientId={null} brandUserId={null} />);
    expect(screen.queryByLabelText("Who it's for")).not.toBeInTheDocument();
  });

  test("saves a client, or the team itself", async () => {
    const user = userEvent.setup();
    answerQuery(api.team.clients.list, [{ _id: "k1", name: "Acme" }]);
    picker();
    const setFor = mutationOf(api.team.clients.setForAutomation);
    renderInApp(
      <ClientPicker automationId={"a1" as never} clientId={"k1" as never} brandUserId={null} />,
    );
    expect(screen.getByLabelText("Who it's for")).toHaveTextContent("Acme");
    await pick(user, screen.getByLabelText("Who it's for"), "Your team");
    expect(setFor).toHaveBeenCalledWith({ automationId: "a1", clientId: null });
  });

  test("Brand: Me saves your own kit, even before the team has a client", async () => {
    const user = userEvent.setup();
    answerQuery(api.team.clients.list, []);
    picker();
    const setFor = mutationOf(api.team.clients.setForAutomation);
    renderInApp(<ClientPicker automationId={"a1" as never} clientId={null} brandUserId={null} />);
    await pick(user, screen.getByLabelText("Who it's for"), "Me, in my brand kit");
    expect(setFor).toHaveBeenCalledWith({ automationId: "a1", clientId: null, me: true });
  });

  test("says whose kit it is when someone else picked theirs", () => {
    answerQuery(api.team.clients.list, []);
    picker();
    renderInApp(<ClientPicker automationId={"a1" as never} clientId={null} brandUserId="u-maya" />);
    expect(screen.getByLabelText("Who it's for")).toHaveTextContent("Maya Ortiz, in their kit");
  });
});
