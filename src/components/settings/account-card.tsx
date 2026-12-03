"use client";

import { AccountSettings } from "@/components/auth/settings/account/account-settings";
import { SecuritySettings } from "@/components/auth/settings/security/security-settings";

import { TabsContent } from "@/components/ui/tabs";

import { ProfileDetails } from "./profile-details";
import { SettingsSection, SettingsTabs } from "./settings-shell";

/**
 * Your account: Better Auth UI's own cards (src/components/auth/settings). Each part is its
 * own component, one per tab.
 */
export function AccountCard() {
  return (
    <SettingsTabs
      label="Account"
      tabs={[
        { id: "profile", label: "Profile" },
        { id: "security", label: "Password And Devices" },
      ]}
    >
      <TabsContent value="profile">
        <AccountProfile />
      </TabsContent>
      <TabsContent value="security">
        <AccountSecurity />
      </TabsContent>
    </SettingsTabs>
  );
}

/**
 * Better Auth UI draws each part as a grey card with a grey strip for its button. Here
 * they sit straight on the page like every other setting: no panels, a heading the size
 * of the other settings headings, and space between the parts (Chowderr, 2026-11-28).
 */
const ON_THE_PAGE =
  "gap-14 [&_[data-slot=card]]:overflow-visible [&_[data-slot=card]]:rounded-none [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:gap-5 [&_[data-slot=card]]:[--card-spacing:0px] [&_[data-slot=card-footer]]:bg-transparent [&_[data-slot=card-footer]]:pt-1 [&_h2]:mb-4 [&_h2]:text-base [&_h2]:font-medium [&_[data-slot=input]]:max-w-md [&_[data-slot=input-group]]:max-w-md";

/**
 * Your photo, name and email address (a new address is approved from the old one first),
 * then your role and time zone.
 */
export function AccountProfile() {
  return (
    <SettingsSection className={ON_THE_PAGE} data-testid="account-profile">
      <AccountSettings className="gap-14 md:gap-14" />
      <ProfileDetails />
    </SettingsSection>
  );
}

/** Your password, linked sign-ins, and every device you are signed in on. */
export function AccountSecurity() {
  return (
    <SettingsSection className={ON_THE_PAGE} data-testid="account-security">
      <SecuritySettings className="gap-14 md:gap-14" />
    </SettingsSection>
  );
}
