import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays, FileText, ShieldCheck, UsersRound } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ministryDirectory } from "@/lib/ministry-directory";

export const Route = createFileRoute("/ministries_/$ministryId")({
  head: ({ params }) => {
    const ministry = ministryDirectory.find((item) => item.id === params.ministryId);
    const title = ministry ? `${ministry.name} — Your Church` : "Ministry — Your Church";
    const description = ministry
      ? `Schedules, members, leadership, and resources for ${ministry.name}.`
      : "Ministry schedules, members, leadership, and resources.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: MinistryPage,
});

const tabs = [
  { value: "schedule", label: "Schedules & Lineup", icon: CalendarDays },
  { value: "members", label: "Members", icon: UsersRound },
  { value: "leadership", label: "Leadership", icon: ShieldCheck },
  { value: "resources", label: "Resources / Notes", icon: FileText },
];

function MinistryPage() {
  const { ministryId } = Route.useParams();
  const ministry = ministryDirectory.find((item) => item.id === ministryId);

  if (!ministry) {
    return (
      <div className="rounded-md border border-border bg-card px-5 py-10 text-center">
        <h1 className="text-base font-semibold text-foreground">Ministry not found</h1>
        <p className="mt-1 text-xs text-muted-foreground">Choose a ministry from the menu.</p>
      </div>
    );
  }

  const MinistryIcon = ministry.icon;

  return (
    <>
      <PageHeader title={ministry.name} subtitle="Ministry workspace" />
      <div className="mb-5 flex items-center gap-3 border-b border-border pb-4">
        <span className="grid h-10 w-10 place-items-center rounded-md bg-accent text-accent-foreground">
          <MinistryIcon className="h-5 w-5" />
        </span>
        <div>
          <p className="text-xs font-medium text-foreground">{ministry.description}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">Schedules, roster, leadership, and shared resources</p>
        </div>
      </div>

      <Tabs defaultValue="schedule" className="w-full">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 text-muted-foreground">
          {tabs.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              className="h-9 shrink-0 gap-2 rounded-none border-b-2 border-transparent px-3 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="schedule" className="mt-4">
          <SectionHeading title="Schedules & Lineup" description="Practice dates and church service slots assigned to this ministry." />
          <EmptyPanel title="No schedules yet" description="Office-created service slots and ministry training dates will appear here." />
        </TabsContent>
        <TabsContent value="members" className="mt-4">
          <SectionHeading title="Ministry members" description="Church members can serve in more than one ministry, with a role for each team." />
          <EmptyPanel title="No members assigned" description="This roster will show each member and their ministry role or serving title." />
        </TabsContent>
        <TabsContent value="leadership" className="mt-4">
          <SectionHeading title="Ministry leadership" description="The church can set its own title for the person leading this ministry." />
          <EmptyPanel title="No ministry head assigned" description="The appointed head or director and their delegated responsibilities will appear here." />
        </TabsContent>
        <TabsContent value="resources" className="mt-4">
          <SectionHeading title="Resources & notes" description={`Shared files, guidelines, and notes for ${ministry.name}.`} />
          <EmptyPanel title="No shared resources" description="Files and ministry notes will be organized here for the team." />
        </TabsContent>
      </Tabs>
    </>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

function EmptyPanel({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center border-y border-border px-5 py-8 text-center">
      <p className="text-xs font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-lg text-xs text-muted-foreground">{description}</p>
    </div>
  );
}
