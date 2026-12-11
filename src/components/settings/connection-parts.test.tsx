import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { AlsoConnected, ConnectedAs, SignInLost, SwitchRow } from "./connection-parts";

describe("rows a connected-account card repeats", () => {
  test("connected as a name and email, with Disconnect", async () => {
    const onDisconnect = vi.fn();
    render(
      <ConnectedAs
        name="Jordan Lee"
        email="jordan@salthouse.test"
        disabled={false}
        onDisconnect={onDisconnect}
      />,
    );
    expect(screen.getByText(/Connected as/).textContent).toBe(
      "Connected as Jordan Lee · jordan@salthouse.test",
    );
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(onDisconnect).toHaveBeenCalledOnce();
  });

  test("a lost sign-in names the service and offers Connect Again", async () => {
    const onConnect = vi.fn();
    render(<SignInLost service="Dropbox" disabled={false} onConnect={onConnect} />);
    expect(
      screen.getByText("Dropbox stopped accepting your sign-in, so nothing new comes in."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Connect Again" }));
    expect(onConnect).toHaveBeenCalledOnce();
  });

  test("a switch row is labelled and says what it does", async () => {
    const onChange = vi.fn();
    render(
      <SwitchRow
        id="auto"
        label="Bring In New Files by Themselves"
        checked={false}
        disabled={false}
        onChange={onChange}
      >
        New files go to the Library.
      </SwitchRow>,
    );
    expect(screen.getByText("New files go to the Library.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Bring In New Files by Themselves" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test("teammates also connected, by member name and account; nothing when none", () => {
    const { container, rerender } = render(
      <AlsoConnected
        others={[
          { memberName: "Sam Ortiz", account: "sam@salthouse.test" },
          { memberName: null, account: "studio@salthouse.test" },
        ]}
        account={(one) => one.account}
      />,
    );
    expect(container.textContent).toBe(
      "Also connected on this team: Sam Ortiz (sam@salthouse.test), studio@salthouse.test.",
    );
    rerender(<AlsoConnected others={[]} account={() => ""} />);
    expect(container.textContent).toBe("");
  });
});
