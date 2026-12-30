"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import * as React from "react";
import {
  ArrowLeft,
  Bell,
  Blocks,
  CircleUser,
  Check,
  ChevronsUpDown,
  Camera,
  Clapperboard,
  Contact,
  Film,
  CalendarDays,
  FolderKanban,
  FolderTree,
  Gauge,
  Server,
  History,
  Home,
  Inbox,
  Layers,
  Library,
  LifeBuoy,
  ListChecks,
  MessagesSquare,
  Palette,
  Captions,
  PanelsTopLeft,
  type LucideIcon,
  SquareFunction,
  Users,
  Waypoints,
  Bot,
  KeyRound,
} from "lucide-react";
import Link from "next/link";

import { useAppearance } from "@/components/appearance/use-appearance";
import { usePathname, useRouter } from "next/navigation";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  settingsGroupsFor,
  settingsLocation,
  type SettingsSlug,
} from "@/components/settings/settings-pages";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { authClient } from "@/lib/auth-client";
import { useActiveTeam } from "@/lib/team-context";
import { useFileLink } from "@/lib/use-brand-upload";
import { useQuietQuery } from "@/lib/use-quiet-query";

import { useUnseenAlerts } from "@/components/inbox/alert-notices";
import { adminRouteFor, adminRoutes } from "@/components/admin/admin-routes";

import { EditionNote } from "./edition-note";
import { NavUser, type ShellUser } from "./nav-user";

// The agent joins this list when its phase lands.
type NavItem = { title: string; url: string; icon: LucideIcon };

const navEveryday: NavItem[] = [
  { title: "Home", url: "/", icon: Home },
  { title: "Inbox", url: "/inbox", icon: Inbox },
  { title: "Automations", url: "/automations", icon: Waypoints },
  { title: "Agent", url: "/agent", icon: Bot },
  { title: "Runs", url: "/runs", icon: History },
  { title: "Projects", url: "/projects", icon: FolderKanban },
  { title: "Calendar", url: "/calendar", icon: CalendarDays },
  { title: "Review", url: "/review", icon: MessagesSquare },
  { title: "Clients", url: "/clients", icon: Contact },
  { title: "Creators", url: "/creators", icon: Camera },
  { title: "Library", url: "/library", icon: Library },
  { title: "Effects", url: "/effects", icon: Layers },
  { title: "Brand", url: "/brand", icon: Palette },
  { title: "Files", url: "/files", icon: FolderTree },
];

// For building and testing automations: single steps run by hand, and every job sent.
const navBuilder: NavItem[] = [
  { title: "Steps", url: "/steps", icon: SquareFunction },
  { title: "Jobs", url: "/jobs", icon: ListChecks },
  { title: "Toolkit", url: "/toolkit", icon: Gauge },
];

export const navMain: NavItem[] = [...navEveryday, ...navBuilder];

/** The nav entry a path belongs to: "/steps/video-trim" belongs to Steps. */
/** Get Help sits at the bottom of the menu, apart from the pages above. */
const HELP: NavItem = { title: "Get Help", url: "/help", icon: LifeBuoy };

/** Pages reached from somewhere else (Style Setup from the team's brand kit): named, not in the menu. */
const OFF_MENU: NavItem[] = [{ title: "Style Setup", url: "/brand/style-setup", icon: Palette }];

export function navItemFor(pathname: string) {
  if (pathname === HELP.url || pathname.startsWith(`${HELP.url}/`)) return HELP;
  const off = OFF_MENU.find((item) => pathname === item.url || pathname.startsWith(`${item.url}/`));
  if (off) return off;
  return navMain.find((item) => item.url !== "/" && pathname.startsWith(item.url)) ?? navMain[0];
}

/** What the dashboard tour calls a menu entry it points at ("/runs" is "tour-runs"). */
const tourStepFor = (url: string) => `tour-${url === "/" ? "home" : url.slice(1)}`;

export const isSettingsPath = (pathname: string) =>
  pathname === "/settings" || pathname.startsWith("/settings/");

const SETTINGS_ICONS: Record<SettingsSlug, React.ComponentType<{ className?: string }>> = {
  account: CircleUser,
  notifications: Bell,
  captions: Captions,
  motion: PanelsTopLeft,
  team: Users,
  integrations: Blocks,
  agent: MessagesSquare,
  toolkit: Server,
  broll: Clapperboard,
  editors: Film,
  plan: KeyRound,
};

const LAST_APP_PAGE = "takewon:last-app-page";

/**
 * Remembers the last page outside settings, so "Back to app" returns there, the way
 * Linear's settings do.
 */
function useBackToApp(pathname: string) {
  React.useEffect(() => {
    try {
      if (!isSettingsPath(pathname)) sessionStorage.setItem(LAST_APP_PAGE, pathname);
    } catch {
      // Storage can be blocked; Home is a fine place to go back to.
    }
  }, [pathname]);
  return React.useSyncExternalStore(noChanges, readLastAppPage, () => "/");
}

const noChanges = () => () => {};

function readLastAppPage() {
  try {
    return sessionStorage.getItem(LAST_APP_PAGE) ?? "/";
  } catch {
    return "/";
  }
}

/** How many alerts are new, beside Inbox in the menu; nothing when all are seen. */
function InboxCount() {
  const unseen = useUnseenAlerts();
  if (unseen === 0) return null;
  return (
    <>
      <span
        data-alerts-count
        aria-hidden="true"
        className="bg-destructive ml-auto flex h-5 group-data-[collapsible=icon]:hidden min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-none font-medium text-white tabular-nums"
      >
        {unseen > 99 ? "99+" : unseen}
      </span>
      <span className="sr-only">{`, ${unseen} new`}</span>
    </>
  );
}

/** A red count beside a menu entry, hidden while the menu is folded to icons. */
function MenuCount({ count, label }: { count: number; label: string }) {
  if (count === 0) return null;
  return (
    <>
      <span
        aria-hidden="true"
        className="bg-destructive ml-auto flex h-5 group-data-[collapsible=icon]:hidden min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-none font-medium text-white tabular-nums"
      >
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only">{`, ${count} ${label}`}</span>
    </>
  );
}

/** Questions support hasn't read yet, beside Support under Admin. */
function SupportCount() {
  return <MenuCount count={useQuietQuery(api.team.support.staffUnread, {}) ?? 0} label="unread" />;
}

/**
 * Get Help, at the bottom of the menu above the person, where Linear and Notion keep help.
 * It remembers the page it was opened from, so a question carries it. A count shows
 * answers the person hasn't read.
 */
function GetHelp({ pathname }: { pathname: string }) {
  const unread = useQuietQuery(api.team.support.unread, {}) ?? 0;
  const here = pathname.startsWith("/help");
  const href = here ? "/help" : `/help?from=${encodeURIComponent(pathname)}`;
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton asChild tooltip="Get Help" isActive={here}>
          <Link href={href} data-get-help>
            <LifeBuoy />
            <span>Get Help</span>
            <MenuCount count={unread} label="new answers" />
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** The team's logo once it has one in Settings, and a plain mark until then. */
function TeamMark() {
  const team = useActiveTeam();
  const logo = useQuietQuery(api.team.teamSettings.get, { organizationId: team.id })?.brand.logo;
  const link = useFileLink(logo);
  if (link) {
    return (
      <div className="flex aspect-square size-8 items-center justify-center overflow-hidden rounded-lg">
        {/* The file sits in the team's own storage, so there is nothing for Next to resize. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={link} alt="" className="size-full object-contain" />
      </div>
    );
  }
  return (
    <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
      <Clapperboard className="size-4" aria-hidden="true" />
    </div>
  );
}

export function AppSidebar({
  teamName,
  edition,
  user,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  teamName: string;
  edition: string;
  user: ShellUser;
}) {
  const pathname = usePathname();
  const look = useAppearance();
  const back = useBackToApp(pathname);
  const inSettings = isSettingsPath(pathname);
  const team = useActiveTeam();
  // Teams on a toolkit run for them have no server to watch, so no Toolkit page.
  const toolkitShown = useQuietQuery(api.integrations.toolkitHealth.shown, {
    organizationId: team.id,
  });
  const builder =
    toolkitShown === false ? navBuilder.filter((item) => item.url !== "/toolkit") : navBuilder;
  // Only whoever runs this copy sees the Platform Admin pages. "Platform" keeps them apart
  // from a team's own admin role; the code calls this person the operator.
  const operator = useQuietQuery(api.team.operator.me, {}) === true;
  const activeUrl = adminRouteFor(pathname)?.url ?? navItemFor(pathname).url;

  return (
    <Sidebar variant={look.sidebar} collapsible={look.fold} {...props}>
      <SidebarHeader>
        <TeamMenu teamName={teamName} edition={edition} />
      </SidebarHeader>
      {inSettings ? (
        <SettingsMenu pathname={pathname} back={back} hosted={edition === "Hosted"} />
      ) : (
        <SidebarContent>
          {[
            { label: null, items: navEveryday },
            { label: "Builder", items: builder },
            ...(operator ? [{ label: "Platform Admin", items: adminRoutes }] : []),
          ].map((group) => (
            <SidebarGroup
              key={group.label ?? "everyday"}
              {...(group.label === "Builder" ? { "data-tour-step-id": "tour-builder" } : {})}
            >
              {/* Folded, the label would sit invisibly over the entry above it and take its clicks. */}
              {group.label && (
                <SidebarGroupLabel className="group-data-[collapsible=icon]:hidden">
                  {group.label}
                </SidebarGroupLabel>
              )}
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton
                        asChild
                        tooltip={item.title}
                        isActive={activeUrl === item.url}
                      >
                        <Link
                          href={item.url}
                          data-tour-step-id={tourStepFor(item.url)}
                          {...(item.url === "/inbox" ? { "data-alerts-bell": true } : {})}
                        >
                          <item.icon />
                          <span>{item.title}</span>
                          {item.url === "/inbox" && <InboxCount />}
                          {item.url === "/admin/support" && <SupportCount />}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
      )}
      <SidebarFooter>
        <GetHelp pathname={pathname} />
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * The team's name at the top of the menu. It switches between the teams the person is on,
 * and says what the Hosted (or Self-hosted) under the name means. Settings and inviting
 * live in Settings, opened from the person's own menu, the way Linear and Slack keep
 * switching apart from settings.
 */
function TeamMenu({ teamName, edition }: { teamName: string; edition: string }) {
  const { isMobile } = useSidebar();
  const active = useActiveTeam();
  const teams = useQuery(api.team.teams.mine, {});
  const router = useRouter();

  async function switchTo(id: string) {
    if (id === active.id) return;
    await authClient.organization.setActive({ organizationId: id });
    router.push("/");
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              aria-label={`${teamName}, switch team`}
              data-tour-step-id="tour-team"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <TeamMark />
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{teamName}</span>
                <span className="truncate text-xs">{edition}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" aria-hidden="true" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="start"
            sideOffset={4}
          >
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              Teams
            </DropdownMenuLabel>
            {(teams ?? [{ id: active.id, name: teamName }]).map((team) => (
              <DropdownMenuItem
                key={team.id}
                aria-current={team.id === active.id ? "true" : undefined}
                onSelect={() => void switchTo(team.id)}
              >
                <span
                  aria-hidden="true"
                  className="bg-muted text-foreground flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-medium"
                >
                  {team.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="min-w-0 flex-1 truncate">{team.name}</span>
                {team.id === active.id && <Check className="size-4" aria-hidden="true" />}
              </DropdownMenuItem>
            ))}
            <EditionNote hosted={edition === "Hosted"} />
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** While settings are open, the menu becomes the list of settings pages. */
function SettingsMenu({
  pathname,
  back,
  hosted,
}: {
  pathname: string;
  back: string;
  /**
   * The hosted app leaves out what only a self-hosted copy has: a licence key (its plans
   * are a separate page) and a toolkit of its own (SELF_HOSTED_ONLY).
   */
  hosted: boolean;
}) {
  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild className="text-muted-foreground">
                <Link href={back}>
                  <ArrowLeft />
                  <span>Back to app</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      <nav aria-label="Settings" className="contents">
        {settingsGroupsFor(hosted).map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel className="group-data-[collapsible=icon]:hidden">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.pages.map((page) => {
                  const href = `/settings/${page.slug}`;
                  const Icon = SETTINGS_ICONS[page.slug];
                  // An app's page under Integrations keeps Integrations lit.
                  const active = settingsLocation(pathname)?.menu === page.slug;
                  return (
                    <SidebarMenuItem key={page.slug}>
                      <SidebarMenuButton asChild tooltip={page.title} isActive={active}>
                        <Link href={href} aria-current={active ? "page" : undefined}>
                          <Icon />
                          <span>{page.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </nav>
    </SidebarContent>
  );
}
