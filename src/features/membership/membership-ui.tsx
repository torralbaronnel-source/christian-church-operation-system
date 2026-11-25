import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy, Mail, Phone, QrCode, UserRound, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isMaskedContact } from "@/features/privacy/privacy-directory";
import {
  formatDate,
  fullName,
  initials,
  memberStatusLabels,
  memberStatusTones,
  milestoneBadgeOf,
  normalizeMinistry,
  spiritualMilestones,
  type MemberRecord,
  type MemberStatus,
} from "./membership-directory";
import { MembershipPass } from "./MembershipPass";
import { householdRoleLabels, sortHouseholdMembers, type HouseholdRecord } from "@/features/households/households-directory";

// The four metric tiles above the directory. Compact, one line of context each.
export function MetricTile({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "positive" | "attention";
}) {
  const valueTone =
    tone === "positive" ? "text-emerald-700" : tone === "attention" ? "text-amber-700" : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-lg font-semibold leading-none ${valueTone}`}>{value}</p>
      {hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function StatusBadge({ status }: { status: MemberStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${memberStatusTones[status]}`}
    >
      {memberStatusLabels[status]}
    </span>
  );
}

export function MilestoneBadge({ member }: { member: MemberRecord }) {
  return <span className="text-[10px] text-muted-foreground">{milestoneBadgeOf(member)}</span>;
}

/** Copy-to-clipboard member number; the badge every screen shows. */
export function MemberNoBadge({ value, onCopy }: { value: string; onCopy?: () => void }) {
  return (
    <button
      type="button"
      onClick={onCopy}
      title={onCopy ? "Copy member number" : value}
      className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-primary hover:bg-accent"
    >
      {value}
    </button>
  );
}

export function Avatar({ member, size = 32 }: { member: Pick<MemberRecord, "firstName" | "lastName">; size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-accent text-[10px] font-semibold text-primary"
      style={{ width: size, height: size }}
    >
      {initials(member)}
    </span>
  );
}

/** One labelled row in the detail workspace, blank shown as a dash. */
export function InfoRow({ label, value }: { label: string; value?: string | null | undefined }) {
  const text = value && String(value).trim() ? String(value) : "—";
  return (
    <div className="flex items-start gap-2 border-b border-border py-1.5 last:border-b-0">
      <dt className="w-28 shrink-0 text-[11px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words text-[11px] font-medium">{text}</dd>
    </div>
  );
}

/** Replaces a newline-separated contact list with icon rows on mobile. */
export function ThumbAction({
  icon: Icon,
  label,
  href,
}: {
  icon: LucideIcon;
  label: string;
  href: string;
}) {
  return (
    <a
      href={href}
      className="flex flex-1 flex-col items-center gap-1 rounded-md py-1.5 text-[10px] font-medium text-primary hover:bg-accent"
    >
      <Icon className="h-4 w-4" />
      {label}
    </a>
  );
}

/**
 * The Stripe-style two-column workspace. Left: the pass and contact details.
 * Right: the spiritual journey, family and pastoral tabs.
 */
export function MemberWorkspace({
  member,
  churchName,
  canViewNotes,
  household,
  onEdit,
  onArchive,
  milestonePanel,
}: {
  member: MemberRecord;
  churchName: string;
  canViewNotes: boolean;
  /** The family unit this member is linked to, when their church keeps one. */
  household?: HouseholdRecord | null | undefined;
  /** The recorded milestones and the form that adds the next one. */
  milestonePanel?: ReactNode;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const [tab, setTab] = useState<"journey" | "family" | "pastoral">("journey");
  const ministry = normalizeMinistry(member.ministry);
  const milestones = spiritualMilestones(member);
  const tabs: { id: typeof tab; label: string }[] = [
    { id: "journey", label: "Spiritual journey" },
    { id: "family", label: "Family" },
    ...(canViewNotes ? [{ id: "pastoral" as const, label: "Pastoral" }] : []),
  ];

  return (
    <div className="grid min-h-0 gap-0 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
      {/* Left column — the pass and contact details */}
      <div className="space-y-4 border-b border-border p-4 md:border-b-0 md:border-r">
        <MembershipPass member={member} churchName={churchName} />
        <dl className="border-t border-border pt-2">
          <InfoRow label="Phone" value={member.phone} />
          <InfoRow label="Email" value={member.email} />
          <InfoRow label="Social" value={member.socialMedia} />
          <InfoRow label="Address" value={member.homeAddress} />
          <InfoRow label="Civil status" value={member.civilStatus} />
          <InfoRow label="Birthday" value={formatDate(member.birthday)} />
          <InfoRow label="Emergency" value={member.emergencyContact} />
          <InfoRow label="Emergency phone" value={member.emergencyPhone} />
        </dl>
      </div>

      {/* Right column — journey, family, care */}
      <div className="min-w-0 p-4">
        <div className="mb-3 flex gap-1 overflow-x-auto border-b border-border">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={`shrink-0 border-b-2 px-2.5 py-1.5 text-[11px] font-medium ${
                tab === entry.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        {tab === "journey" && (
          <div className="space-y-4">
            <div className="rounded-md border border-border">
              {milestones.map((milestone) => (
                <div key={milestone.key} className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${milestone.date ? "bg-primary" : "border border-dashed border-muted-foreground"}`}
                  />
                  <span className="w-32 shrink-0 text-[11px] text-muted-foreground">{milestone.label}</span>
                  <span className="text-[11px] font-medium">
                    {milestone.date ? formatDate(milestone.date) : "—"}
                  </span>
                </div>
              ))}
            </div>
            <dl>
              <InfoRow label="Ministry" value={ministry} />
              <InfoRow label="Serving title" value={member.servingTitle} />
              <InfoRow label="Household" value={member.householdName} />
            </dl>
            {milestonePanel && (
              <Section title="Milestones & certificates">
                {milestonePanel}
              </Section>
            )}
          </div>
        )}

        {tab === "family" && (
          <div className="space-y-3">
            {household ? (
              <section className="space-y-1.5 rounded-md border border-border p-2.5">
                <h4 className="text-[11px] font-semibold">{household.familyName} family</h4>
                {household.address && (
                  <p className="text-[10px] text-muted-foreground">{household.address}</p>
                )}
                <ul className="space-y-1 pt-1">
                  {sortHouseholdMembers(household.members).map((entry) => (
                    <li
                      key={entry.memberId}
                      className={`flex items-center gap-2 text-[11px] ${
                        entry.memberId === member.id ? "font-semibold" : ""
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{entry.fullName}</span>
                      <span className="shrink-0 rounded border border-border bg-muted/40 px-1 py-0.5 text-[10px] text-muted-foreground">
                        {householdRoleLabels[entry.householdRole]}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <dl>
                <InfoRow label="Household" value={member.householdName} />
                <InfoRow label="Role" value={member.familyRole} />
              </dl>
            )}
            <Section title="Family notes">
              {member.familyNotes ? (
                <p className="whitespace-pre-wrap break-words text-[11px]">{member.familyNotes}</p>
              ) : (
                <Blank icon={UserRound} text="No household details recorded." />
              )}
            </Section>
          </div>
        )}

        {tab === "pastoral" && canViewNotes && (
          <Section title="Pastoral care notes">
            {member.pastoralNotes ? (
              <p className="whitespace-pre-wrap break-words text-[11px]">{member.pastoralNotes}</p>
            ) : (
              <Blank icon={UserRound} text="No pastoral notes on file." />
            )}
          </Section>
        )}

        <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
          <Button size="sm" variant="outline" onClick={onEdit} className="text-xs">
            Edit record
          </Button>
          <Button size="sm" variant="ghost" onClick={onArchive} className="text-xs text-muted-foreground hover:text-destructive">
            Archive member
          </Button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-[11px] font-semibold">{title}</h4>
      {children}
    </section>
  );
}

function Blank({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-4 py-6 text-center">
      <Icon className="h-4 w-4 text-muted-foreground" />
      <p className="text-[11px] text-muted-foreground">{text}</p>
    </div>
  );
}

/** The mobile card view of a member, used when the density toggle is on. */
export function MemberCard({
  member,
  onOpen,
  onPass,
}: {
  member: MemberRecord;
  onOpen: () => void;
  onPass: () => void;
}) {
  const ministry = normalizeMinistry(member.ministry);
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="flex items-start gap-2">
        <Avatar member={member} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-semibold">{fullName(member)}</p>
          <p className="font-mono text-[10px] text-primary">{member.permanentMemberNo}</p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
            {ministry ? `${ministry}${member.servingTitle ? ` • ${member.servingTitle}` : ""}` : "—"}
          </p>
        </div>
        <StatusBadge status={member.status} />
      </div>
      <div className="mt-2 flex items-center gap-2 border-t border-border pt-2 text-[10px] text-muted-foreground">
        {member.phone && (
          <span className="inline-flex items-center gap-1">
            <Phone className="h-3 w-3" />
            {member.phone}
          </span>
        )}
        {member.email && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Mail className="h-3 w-3 shrink-0" />
            <span className="truncate">{member.email}</span>
          </span>
        )}
      </div>
      <div className="mt-2 flex gap-1.5">
        <Button size="sm" variant="outline" onClick={onOpen} className="h-7 flex-1 text-[10px]">
          View
        </Button>
        <Button size="sm" variant="outline" onClick={onPass} className="h-7 flex-1 text-[10px]">
          <QrCode className="h-3 w-3" /> Pass
        </Button>
      </div>
    </div>
  );
}

export { ChevronDown };

/**
 * A member's phone and email as the directory shows them.
 *
 * A masked value is printed as plain text and gets no call, mail or copy action:
 * the server already hid it, and a dialler pointed at `0917-***-4567` would try to
 * reach a number that does not exist. An unmasked value becomes a working `tel:`
 * or `mailto:` link with a one-click copy beside it, which is how a pastor rings
 * someone during an emergency.
 */
export function ContactCell({
  phone,
  email,
}: {
  phone?: string | null | undefined;
  email?: string | null | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
      <ContactLine value={phone} kind="phone" />
      <ContactLine value={email} kind="email" />
    </div>
  );
}

function ContactLine({
  value,
  kind,
}: {
  value?: string | null | undefined;
  kind: "phone" | "email";
}) {
  const text = (value ?? "").trim();
  if (!text) return <span>—</span>;
  if (isMaskedContact(text))
    return (
      <span className="truncate font-mono" title="Hidden for your role">
        {text}
      </span>
    );
  const href = kind === "phone" ? `tel:${text.replace(/[^\d+]/g, "")}` : `mailto:${text}`;
  return (
    <span className="group/contact flex min-w-0 items-center gap-1">
      <a
        href={href}
        onClick={(event) => event.stopPropagation()}
        title={kind === "phone" ? "Call this number" : "Send an email"}
        className="truncate font-medium text-foreground hover:text-primary hover:underline"
      >
        {text}
      </a>
      <CopyContactButton text={text} label={kind === "phone" ? "phone number" : "email address"} />
    </span>
  );
}

/** Copies one value and shows a tick, because a silent copy looks like a miss. */
function CopyContactButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => setCopied(false));
      }}
      className="shrink-0 rounded p-0.5 opacity-40 transition hover:bg-accent hover:text-foreground group-hover/contact:opacity-100"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}
