# CCOS — Next Update Specification (Release Plan)

Saved decisions for the update covering the **App Shell (Sidebar)**, **Live Attendance & QR Scanner**, and the **User Account area**.

---

## 1. Sidebar & App Shell (`src/components/AppShell.tsx`)

**Problem:** the collapse button sat at the bottom-left, stealing the space that belongs to the user account. There was no fast way to see who is signed in.

**Decisions**

1. **Collapse toggle moves to the top-left**, beside the church logo and name. When collapsed the icon sits alone so the menu can be expanded again.
2. **Bottom-left user account card** replaces the old collapse button:
   - circular avatar with initials,
   - name (`text-xs font-medium`),
   - title / role (`text-[10px] text-muted-foreground`),
   - a gear shortcut to `/settings`.
   - Collapsed (`w-14`): avatar only, with a tooltip.
3. **Small screens never lose navigation:** the mobile drawer keeps the full navigation list, opened from the header menu button.

---

## 2. QR generation and scanning

**Problems found**

- The scanner depended on the browser's built-in `BarcodeDetector`, which iOS Safari and many mobile browsers do not have — so it reported "no camera" and never scanned.
- There was no front/rear camera switch.
- The check-in desk looked members up in the demo directory instead of the saved membership records, so a real member's QR could "scan" but not find them.

**Decisions**

1. **Universal canvas-based decoder** (`jsqr`) works on iPhone, Android, iPad and kiosk tablets. The frame is drawn to a canvas and decoded there, not by the browser detector.
2. **Rear / front camera switch.** Rear by default for ushers scanning members' passes; front for kiosk mode where the member scans themself.
3. **Clear success and error states:** a soft chime and a green flash on a successful scan, and plain messages for "not a CCOS code", "camera blocked", "camera unavailable" and "already checked in".
4. **Lookup order:** the scanned number is resolved against the saved membership records first, then the demo directory, so a real pass finds its person.

---

## 3. User account area (`/settings`)

**Decisions**

1. Profile details are editable: full name, title / role, email, phone and church name.
2. Preferences are editable: default density (comfortable / compact), landing section, sidebar starts collapsed, 12-hour clock.
3. Changes **save to the database** and are re-read on reload, so the sidebar account card, page header and list density all reflect them.
4. Validation is server-side: a blank name or a malformed email is refused with a plain message, and the saved row is never half-written.

**Schema:** one `account_profiles` table (single-tenant for now, keyed by profile id), because identity itself stays in WorkOS — this table holds display details and preferences only, never credentials.

---

## 4. Files

| File | Scope |
|---|---|
| `src/components/AppShell.tsx` | Top-left collapse toggle, bottom-left account card, mobile drawer keeps navigation |
| `src/features/events/AttendanceDesk.tsx` | Universal scanner, rear/front switch, feedback states |
| `src/features/account/*` | Account profile + preferences module and `/settings` page |
| `src/lib/schema.ts` | `account_profiles` table |
| `src/lib/roles-directory.ts` | Module label "Church Membership" |

---

## 5. Not changed

- Routing stays as it is (`/`, `/events`, `/attendance`, `/members`, `/finance`, `/ministries`, `/settings`, `/dev`).
- The theme, colour tokens and component library stay as they are.
- Identity and credentials stay in WorkOS; nothing here stores a password.
