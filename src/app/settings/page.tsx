import type { Metadata } from "next";
import { PageTitle } from "@/ui/kit";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <main>
      <PageTitle
        art="shield"
        lead="Your handle, what the public can see, and where alerts go."
      >
        Settings
      </PageTitle>
      <SettingsView />
    </main>
  );
}
