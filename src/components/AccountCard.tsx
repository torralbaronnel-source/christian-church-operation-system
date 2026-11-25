import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Camera, Check, ChevronUp, Eye, ImageOff, Loader2, LogOut, QrCode, Settings } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { MemberPassDialog } from "@/components/MemberPassDialog";
import {
  accountCard,
  displayTitle,
  dutyStatusDots,
  dutyStatusLabels,
  dutyStatuses,
  profileInitials,
  validateAvatarFile,
  type AccountProfile,
  type DutyStatus,
} from "@/features/account/account-directory";
import {
  removeAccountAvatarFn,
  setDutyStatusFn,
  uploadAccountAvatarFn,
} from "@/features/account/account.functions";

// The account card pinned to the bottom of the sidebar.
//
// Two separate triggers, the way Slack and Discord split them: the picture opens
// the photo menu, and the name with its chevron opens the account menu. Keeping
// them apart means the photo options never crowd the pass, presence, settings
// and sign-out rows — and no button is ever nested inside another.
//
// In the collapsed icon rail only the picture fits, so it carries both groups
// under one menu, separated by a divider.

/** Read a picked file as base64 so it can travel inside the request body. */
function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("That photo could not be read. Choose another file."));
    reader.readAsDataURL(file);
  });
}

export function AccountCard({
  profile,
  collapsed = false,
  signedIn = false,
  onNavigate,
  onSignOut,
  onProfileSaved,
}: {
  profile: AccountProfile | undefined;
  collapsed?: boolean;
  signedIn?: boolean;
  onNavigate?: (() => void) | undefined;
  onSignOut: () => void;
  onProfileSaved?: ((profile: AccountProfile) => void) | undefined;
}) {
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const card = profile
    ? accountCard(profile)
    // A demo visitor has no account, and the card used to claim "Signed in" for
    // them — the demo says out loud that nothing here is theirs.
    : { name: "Your account", title: "Not signed in", initials: profileInitials({ fullName: "" }), avatarUrl: null };
  const photo = photoFailed ? null : card.avatarUrl;
  const duty: DutyStatus = profile?.dutyStatus ?? "active";
  const dutyLabel = dutyStatusLabels[duty];

  function closeMenus() {
    setPhotoMenuOpen(false);
    setAccountMenuOpen(false);
  }

  async function upload(chosen: File) {
    setProblem(null);
    const firstProblem = validateAvatarFile({ type: chosen.type, size: chosen.size });
    if (firstProblem) {
      setProblem(firstProblem);
      return;
    }
    setBusy(true);
    try {
      const raw = await readPhoto(chosen);
      const dataBase64 = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
      const result = await uploadAccountAvatarFn({
        data: { fileName: chosen.name, contentType: chosen.type, dataBase64 },
      });
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      setPhotoFailed(false);
      onProfileSaved?.(result.data);
      closeMenus();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not save your photo. Try again in a moment.");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function remove() {
    setProblem(null);
    setBusy(true);
    try {
      const result = await removeAccountAvatarFn();
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      setPhotoFailed(false);
      onProfileSaved?.(result.data);
      closeMenus();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not remove your photo. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function changeDuty(next: DutyStatus) {
    if (next === duty) return;
    setProblem(null);
    setBusy(true);
    try {
      const result = await setDutyStatusFn({ data: { status: next } });
      if (!result.ok) {
        setProblem(result.error);
        return;
      }
      onProfileSaved?.(result.data);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not change your presence. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // The photo rows. Used on their own by the picture trigger, and as the first
  // group when the rail is collapsed and one menu has to carry everything.
  const photoRows = (
    <>
      <div className="px-2 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        Profile photo
      </div>
      {card.avatarUrl && (
        <DropdownMenuItem onSelect={() => setViewing(true)}>
          <Eye className="mr-2 h-3.5 w-3.5" />
          View photo
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        disabled={busy}
        onSelect={(event) => {
          // Keep the menu open so the upload's progress and any refusal are
          // visible right where the action started.
          event.preventDefault();
          fileInput.current?.click();
        }}
      >
        <Camera className="mr-2 h-3.5 w-3.5" />
        Change profile picture
      </DropdownMenuItem>
      {card.avatarUrl && (
        <DropdownMenuItem
          disabled={busy}
          onSelect={(event) => {
            event.preventDefault();
            void remove();
          }}
        >
          <ImageOff className="mr-2 h-3.5 w-3.5" />
          Remove picture
        </DropdownMenuItem>
      )}
    </>
  );

  // Everything that belongs to the account rather than to the picture.
  const accountRows = (
    <>
      <div className="flex items-center gap-2 px-2 py-1.5">
        <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground">
          {photo ? (
            <img src={photo} alt="" className="h-8 w-8 object-cover" onError={() => setPhotoFailed(true)} />
          ) : (
            card.initials
          )}
          <span
            aria-hidden="true"
            className={`absolute bottom-0 right-0 h-2 w-2 rounded-full ring-2 ring-popover ${dutyStatusDots[duty]}`}
          />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-xs font-semibold">{card.name}</span>
          <span className="block truncate text-[10px] text-muted-foreground">{card.title}</span>
        </span>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onSelect={(event) => {
          event.preventDefault();
          setPassOpen(true);
          setAccountMenuOpen(false);
        }}
      >
        <QrCode className="mr-2 h-3.5 w-3.5" />
        My church pass
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <div className="px-2 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        Presence
      </div>
      {dutyStatuses.map((status) => (
        <DropdownMenuItem
          key={status}
          disabled={busy}
          onSelect={(event) => {
            event.preventDefault();
            void changeDuty(status);
          }}
        >
          <span className={`mr-2 h-2 w-2 rounded-full ${dutyStatusDots[status]}`} aria-hidden="true" />
          <span className="flex-1">{dutyStatusLabels[status]}</span>
          {status === duty && <Check className="h-3.5 w-3.5 text-primary" />}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <Link to="/settings" onClick={onNavigate} className="cursor-pointer">
          <Settings className="mr-2 h-3.5 w-3.5" />
          Account settings
        </Link>
      </DropdownMenuItem>
      {signedIn && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onSignOut}>
            <LogOut className="mr-2 h-3.5 w-3.5" />
            Sign out
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  return (
    <div>
      {problem && (
        <p role="status" className="mb-1 rounded-md bg-destructive/10 px-2 py-1 text-[10px] leading-tight text-destructive">
          {problem}
        </p>
      )}
      <div className={`flex items-center gap-1.5 rounded-md px-1.5 py-1.5 hover:bg-sidebar-accent ${collapsed ? "justify-center" : ""}`}>
        <DropdownMenu open={photoMenuOpen} onOpenChange={setPhotoMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={collapsed ? `${card.name} — photo, pass, presence and settings` : "Profile photo"}
              aria-label="Profile photo: view, change or remove"
              className="group relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {photo ? (
                <img src={photo} alt="" className="h-8 w-8 object-cover" onError={() => setPhotoFailed(true)} />
              ) : (
                card.initials
              )}
              {/* The camera says "this opens your photo" before the click. */}
              <span className="absolute inset-0 hidden place-items-center bg-foreground/50 text-background group-hover:grid">
                <Camera className="h-3.5 w-3.5" />
              </span>
              {busy && (
                <span className="absolute inset-0 grid place-items-center rounded-full bg-background/70">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </span>
              )}
              <span
                aria-hidden="true"
                className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-sidebar ${dutyStatusDots[duty]}`}
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={collapsed ? "right" : "top"}
            align="start"
            sideOffset={8}
            className="w-56"
          >
            {photoRows}
            {collapsed && (
              <>
                <DropdownMenuSeparator />
                {accountRows}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {!collapsed && (
          <DropdownMenu open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`${card.name} — pass, presence, settings and sign out`}
                className="flex min-w-0 flex-1 items-center gap-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{card.name}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {profile ? displayTitle(profile) : card.title}
                    {profile ? ` · ${dutyLabel}` : ""}
                  </span>
                </span>
                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" sideOffset={8} className="w-60">
              {accountRows}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Choose a profile picture"
        className="hidden"
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) void upload(chosen);
        }}
      />
      <Dialog open={viewing} onOpenChange={setViewing}>
        <DialogContent className="max-w-md">
          <DialogTitle className="text-sm">{card.name}</DialogTitle>
          {photo ? (
            <img src={photo} alt={`${card.name}'s profile picture`} className="max-h-[70vh] w-full rounded-md object-contain" />
          ) : (
            <p className="text-xs text-muted-foreground">There is no photo saved for this account.</p>
          )}
        </DialogContent>
      </Dialog>
      <MemberPassDialog open={passOpen} onOpenChange={setPassOpen} />
    </div>
  );
}
