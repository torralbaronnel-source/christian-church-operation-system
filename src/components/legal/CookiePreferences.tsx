import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useCookiePreferences, type ConsentDecision, type CookieConsent } from "@/lib/cookie-consent";

type RowProps = { title: string; detail: string } & (
  | { control: "always" }
  | { control: "toggle"; checked: boolean; onCheckedChange: (next: boolean) => void }
);

function ConsentRow(props: RowProps) {
  const { title, detail } = props;
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      </div>
      {props.control === "always" ? (
        <span className="shrink-0 rounded-md border border-border bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
          Always active
        </span>
      ) : (
        <Switch checked={props.checked} onCheckedChange={props.onCheckedChange} aria-label={title} />
      )}
    </div>
  );
}

/** The Cookie Preferences dialog: tabs nothing off that the portal needs to sign in. */
export function CookiePreferences({
  open,
  onOpenChange,
  consent,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  consent: CookieConsent;
  onSave: (next: Omit<CookieConsent, "necessary">, decision: ConsentDecision) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Cookie Preferences</DialogTitle>
          <DialogDescription>Manage how cookies and local storage are used on this site.</DialogDescription>
        </DialogHeader>
        <div className="mt-2">
          <ConsentRow
            control="always"
            title="Strictly Necessary Cookies"
            detail="Essential for signing into your church portal, authenticating your tenant permissions, and preventing brute-force attacks."
          />
          <ConsentRow
            control="toggle"
            title="Functional Preferences"
            detail="Remembers your church UI customizations, sidebar display state, and pagination settings between sessions."
            checked={consent.functional}
            onCheckedChange={(next) =>
              onSave(
                { functional: next, analytics: consent.analytics, marketing: consent.marketing },
                "custom",
              )
            }
          />
          <ConsentRow
            control="toggle"
            title="Anonymous Performance Diagnostics"
            detail="Helps CCOS identify slow load times and UI glitches without collecting personal or church identity details."
            checked={consent.analytics}
            onCheckedChange={(next) =>
              onSave(
                { functional: consent.functional, analytics: next, marketing: consent.marketing },
                "custom",
              )
            }
          />
          <ConsentRow
            control="toggle"
            title="Advertising and Remarketing"
            detail="Would let us measure whether our posts bring people to a church page. Nothing is loaded today — saying yes records your permission so we do not have to ask again when we start."
            checked={consent.marketing}
            onCheckedChange={(next) =>
              onSave(
                { functional: consent.functional, analytics: consent.analytics, marketing: next },
                "custom",
              )
            }
          />
        </div>
        <DialogFooter className="mt-4 gap-2">
          <Button
            variant="outline"
            onClick={() => onSave({ functional: false, analytics: false, marketing: false }, "decline_all")}
          >
            Reject non-essential
          </Button>
          <Button
            onClick={() =>
              onSave(
                {
                  functional: consent.functional,
                  analytics: consent.analytics,
                  marketing: consent.marketing,
                },
                "custom",
              )
            }
          >
            Save my preferences
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Footer link that opens the dialog. Same look as the legal links beside it. */
export function CookiePreferencesLink({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="transition-colors hover:text-foreground">
      Cookies
    </button>
  );
}

/** One hook to own the dialog state, used by both footers. */
export function useCookiePreferencesDialog() {
  const state = useCookiePreferences();
  return {
    ...state,
    openDialog: () => state.setOpen(true),
    props: { open: state.open, onOpenChange: state.setOpen, consent: state.consent, onSave: state.save },
  };
}
