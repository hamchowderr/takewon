import Link from "next/link";

/** Says that approvals can be decided in this chat app, and where to choose that. */
export function ChatApprovalsNote({ app }: { app: "Slack" | "Discord" }) {
  return (
    <p className="text-muted-foreground text-sm">
      Approvals can be decided here too: once someone links their {app} account, an automation
      waiting on their approval sends them a message with Approve and Send back. Each person picks
      what comes to {app} under{" "}
      <Link href="/settings/notifications" className="text-foreground underline underline-offset-4">
        Notifications
      </Link>
      .
    </p>
  );
}
