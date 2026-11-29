"use client";

import type { Brand } from "@takewon/automation-core";

import Link from "next/link";

import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";

import { BrandForm, type MusicTrack } from "./brand-form";
import { SettingRow, SettingsSection } from "./settings-shell";

/** The team's brand in Settings. The same form is shown once while setting up. */
export function BrandCard({
  brand,
  music,
  canEdit,
}: {
  brand: Brand;
  music: MusicTrack[];
  canEdit: boolean;
}) {
  return (
    <SettingsSection>
      <StartPageTour tourId="brand" />
      {canEdit && (
        <SettingRow
          label="Style Setup"
          description="Fill all of this in from your website or brand guide, or by answering four questions, and see it on your own video first."
        >
          <Button asChild variant="secondary">
            <Link href="/brand/style-setup">Set up my style</Link>
          </Button>
        </SettingRow>
      )}
      <BrandForm brand={brand} music={music} canEdit={canEdit} rows />
    </SettingsSection>
  );
}
