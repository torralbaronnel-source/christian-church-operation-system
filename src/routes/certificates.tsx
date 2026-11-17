import { createFileRoute } from "@tanstack/react-router";
import { Award, Baby, HeartHandshake, Plus } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/certificates")({
  head: () => ({
    meta: [
      { title: "Certificates — Your Church" },
      { name: "description", content: "Manage baptismal, appreciation, and custom church certificates." },
      { property: "og:title", content: "Certificates — Your Church" },
      { property: "og:description", content: "Manage baptismal, appreciation, and custom church certificates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CertificatesPage,
});

const categories = [
  { value: "baptism", label: "Baptismal Certificate", icon: Baby, description: "Baptism records and certificate templates for church members." },
  { value: "appreciation", label: "Appreciation Certificate", icon: HeartHandshake, description: "Recognition certificates for volunteers and ministry service." },
  { value: "custom", label: "Custom / Other", icon: Plus, description: "Other certificate types configured for this church." },
];

function CertificatesPage() {
  return (
    <>
      <PageHeader title="Certificates" subtitle="Church certificate categories and records." />
      <Tabs defaultValue="baptism" className="w-full">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 text-muted-foreground">
          {categories.map(({ value, label, icon: Icon }) => (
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
        {categories.map(({ value, label, description }) => (
          <TabsContent key={value} value={value} className="mt-4">
            <div className="mb-4 flex items-center gap-2">
              <Award className="h-4 w-4 text-muted-foreground" />
              <div>
                <h2 className="text-sm font-semibold text-foreground">{label}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
              </div>
            </div>
            <div className="flex min-h-40 flex-col items-center justify-center border-y border-border px-5 py-8 text-center">
              <p className="text-xs font-medium text-foreground">No certificates yet</p>
              <p className="mt-1 max-w-lg text-xs text-muted-foreground">Certificate records and templates will appear here.</p>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}