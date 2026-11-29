import { redirect } from "next/navigation";

// Outputs is now the Recently Made tab of Library; old links and bookmarks land there.
export default function Page() {
  redirect("/library?tab=made");
}
