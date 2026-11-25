// Branded transactional email bodies.
//
// Pure string builders, so a test can read the output without a mail service.
// Every interpolated value is escaped: a member's name comes from the church's
// own CRM, and an unescaped `&` or `<` would break the layout at best.

/** Turns text into something safe to place inside an HTML body. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * `2026-12-12 14:05 PHT` — Philippine time, because every church on CCOS is in
 * the Philippines and a UTC stamp makes a pastor second-guess the time.
 */
export function philippineTimestamp(when: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(when);
  const at = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${at("year")}-${at("month")}-${at("day")} ${at("hour")}:${at("minute")} PHT`;
}

export type PasswordResetEmailInput = {
  memberName: string;
  churchName: string;
  resetUrl: string;
  expiresMinutes: number;
  ipAddress: string;
  timestamp: string;
};

export function passwordResetSubject(churchName: string): string {
  return `Reset your ${churchName} portal password`;
}

export function passwordResetText(input: PasswordResetEmailInput): string {
  return [
    `Hello ${input.memberName},`,
    "",
    `Somebody asked to reset the portal password for your ${input.churchName} account.`,
    `If it was you, open this link within ${input.expiresMinutes} minutes:`,
    "",
    input.resetUrl,
    "",
    `Requested: ${input.timestamp} from ${input.ipAddress || "an unknown address"}.`,
    "",
    "The link works once and then stops working.",
    "If you did not ask for this, you can ignore this message — your password has not changed.",
    "",
    "Christian Church Operation System — security notice",
  ].join("\n");
}

/**
 * The reset link email.
 *
 * Deliberately quiet about who the account is: this message can be forwarded or
 * land in a shared inbox, so it names the church and the person but never the
 * role, the ministries or anything else the CRM holds.
 */
export function buildPasswordResetEmail(input: PasswordResetEmailInput): string {
  const name = escapeHtml(input.memberName);
  const church = escapeHtml(input.churchName);
  const link = escapeHtml(input.resetUrl);
  const ip = escapeHtml(input.ipAddress || "not recorded");
  const when = escapeHtml(input.timestamp);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(passwordResetSubject(input.churchName))}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f8fa; margin: 0; padding: 24px; color: #172b4d; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
    .header { background: #172b4d; padding: 24px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 17px; font-weight: 600; }
    .content { padding: 28px; line-height: 1.55; font-size: 14px; }
    .badge { display: inline-block; background: #ebf3ff; color: #315eab; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 12px; margin-bottom: 16px; }
    .info { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 20px 0; font-size: 13px; }
    .row { margin-bottom: 8px; }
    .row:last-child { margin-bottom: 0; }
    .label { color: #64748b; display: inline-block; min-width: 120px; }
    .value { font-weight: 500; color: #0f172a; word-break: break-word; }
    .btn { display: inline-block; background: #315eab; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 6px; font-weight: 600; font-size: 14px; margin: 6px 0 4px; }
    .fallback { font-size: 11px; color: #64748b; word-break: break-all; margin-top: 14px; }
    .footer { padding: 18px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header"><h1>${church}</h1></div>
    <div class="content">
      <div class="badge">Password reset</div>
      <p>Hello <strong>${name}</strong>,</p>
      <p>Somebody asked to reset the portal password for your <strong>${church}</strong> account. If that was you, choose a new password now.</p>
      <p><a href="${link}" class="btn">Choose a new password</a></p>
      <p>The link works once, and stops working after ${input.expiresMinutes} minutes.</p>

      <div class="info">
        <div class="row"><span class="label">Requested</span><span class="value">${when}</span></div>
        <div class="row"><span class="label">From address</span><span class="value">${ip}</span></div>
      </div>

      <p>If you did not ask for this, you can ignore this message — your password has not changed.</p>
      <div class="fallback">If the button does not work, copy this address into your browser:<br>${link}</div>
    </div>
    <div class="footer">
      Christian Church Operation System &bull; Security &amp; Identity
    </div>
  </div>
</body>
</html>`;
}

export type PasswordChangedEmailInput = {
  memberName: string;
  churchName: string;
  ipAddress: string;
  userAgent: string;
  timestamp: string;
  supportUrl: string;
  revokedSessions: number;
};

/** The one-line summary the inbox shows before the message is opened. */
export function passwordChangedSubject(churchName: string): string {
  return `Your ${churchName} portal password was changed`;
}

export function passwordChangedText(input: PasswordChangedEmailInput): string {
  const sessions =
    input.revokedSessions > 0
      ? `${input.revokedSessions} other signed-in device(s) were signed out.`
      : "No other devices were signed in.";
  return [
    `Hello ${input.memberName},`,
    "",
    `The portal password for your ${input.churchName} account was changed.`,
    "",
    `When: ${input.timestamp}`,
    `IP address: ${input.ipAddress || "not recorded"}`,
    `Device: ${input.userAgent || "not recorded"}`,
    "",
    sessions,
    "",
    "If you made this change, you can ignore this message.",
    "If you did not, your account may be at risk — tell your church administrator",
    `straight away, or open ${input.supportUrl}.`,
    "",
    "Christian Church Operation System — security notice",
  ].join("\n");
}

export function buildPasswordChangedEmail(input: PasswordChangedEmailInput): string {
  const name = escapeHtml(input.memberName);
  const church = escapeHtml(input.churchName);
  const ip = escapeHtml(input.ipAddress || "not recorded");
  const agent = escapeHtml(input.userAgent || "not recorded");
  const when = escapeHtml(input.timestamp);
  const support = escapeHtml(input.supportUrl);
  const sessions =
    input.revokedSessions > 0
      ? `For your safety, ${input.revokedSessions} other signed-in device(s) were signed out.`
      : "No other devices were signed in at the time.";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(passwordChangedSubject(input.churchName))}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f8fa; margin: 0; padding: 24px; color: #172b4d; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
    .header { background: #172b4d; padding: 24px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 17px; font-weight: 600; }
    .content { padding: 28px; line-height: 1.55; font-size: 14px; }
    .badge { display: inline-block; background: #ebf3ff; color: #315eab; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 12px; margin-bottom: 16px; }
    .info { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 20px 0; font-size: 13px; }
    .row { margin-bottom: 8px; }
    .row:last-child { margin-bottom: 0; }
    .label { color: #64748b; display: inline-block; min-width: 130px; }
    .value { font-weight: 500; color: #0f172a; word-break: break-word; }
    .warning { background: #fff1f2; border-left: 4px solid #e11d48; padding: 12px 14px; border-radius: 4px; margin: 22px 0; color: #9f1239; font-size: 13px; }
    .btn { display: inline-block; background: #e11d48; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: 600; font-size: 13px; margin-top: 10px; }
    .footer { padding: 18px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header"><h1>${church}</h1></div>
    <div class="content">
      <div class="badge">Security notice</div>
      <p>Hello <strong>${name}</strong>,</p>
      <p>The portal password for your <strong>${church}</strong> account was changed.</p>

      <div class="info">
        <div class="row"><span class="label">Date &amp; time</span><span class="value">${when}</span></div>
        <div class="row"><span class="label">IP address</span><span class="value">${ip}</span></div>
        <div class="row"><span class="label">Device</span><span class="value">${agent}</span></div>
      </div>

      <p>${escapeHtml(sessions)}</p>
      <p>If you made this change, you can safely ignore this message.</p>

      <div class="warning">
        <strong>Did not change your password?</strong><br>
        Someone may have access to your account. Tell your church administrator immediately.
        <br>
        <a href="${support}" class="btn">Report unauthorized access</a>
      </div>
    </div>
    <div class="footer">
      Christian Church Operation System &bull; Security &amp; Identity
    </div>
  </div>
</body>
</html>`;
}

/**
 * The first email a new church receives: its own workspace exists, here is the
 * address, here is what is already inside it.
 *
 * A church that has just been provisioned has no other way to learn its portal
 * address, so this mail carries the address itself rather than pointing at a
 * console the pastor cannot sign in to yet.
 */
export function buildChurchWelcomeEmail(params: {
  churchName: string;
  adminName: string;
  adminEmail: string;
  portalUrl: string;
  /** Whether a separate WorkOS invitation went out to set the password. */
  invitationSent: boolean;
  rolesCreated: number;
  modulesEnabled: number;
  supportUrl: string;
}): string {
  const church = escapeHtml(params.churchName);
  const name = escapeHtml(params.adminName || "there");
  const portal = escapeHtml(params.portalUrl);
  const email = escapeHtml(params.adminEmail);
  const support = escapeHtml(params.supportUrl);
  const nextStep = params.invitationSent
    ? `We sent a separate invitation to <strong>${email}</strong>. Open it and choose a password, then sign in at the address above.`
    : `Sign in at the address above with <strong>${email}</strong>.`;
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f8fa; margin: 0; padding: 24px; color: #172b4d; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
    .header { background: #172b4d; padding: 26px 28px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 18px; font-weight: 600; }
    .header p { margin: 6px 0 0; font-size: 12px; color: #c7d2e4; }
    .content { padding: 28px; line-height: 1.55; font-size: 14px; }
    .badge { display: inline-block; background: #e8f5ec; color: #15803d; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 12px; margin-bottom: 16px; }
    .info { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 20px 0; font-size: 13px; }
    .row { margin-bottom: 8px; }
    .row:last-child { margin-bottom: 0; }
    .label { color: #64748b; display: inline-block; min-width: 132px; }
    .value { font-weight: 500; color: #0f172a; word-break: break-word; }
    .ready { margin: 20px 0; padding: 0 0 0 18px; font-size: 13px; color: #334155; }
    .ready li { margin-bottom: 6px; }
    .btn { display: inline-block; background: #315eab; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 6px; font-weight: 600; font-size: 13px; margin-top: 6px; }
    .footer { padding: 18px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>${church}</h1>
      <p>Your church workspace on CCOS</p>
    </div>
    <div class="content">
      <div class="badge">Workspace ready</div>
      <p>Hello <strong>${name}</strong>,</p>
      <p><strong>${church}</strong> now has its own workspace. Members, attendance, finance and certificates all live at one address:</p>

      <div class="info">
        <div class="row"><span class="label">Portal address</span><span class="value">${portal}</span></div>
        <div class="row"><span class="label">Sign-in email</span><span class="value">${email}</span></div>
        <div class="row"><span class="label">Roles created</span><span class="value">${params.rolesCreated}</span></div>
        <div class="row"><span class="label">Modules enabled</span><span class="value">${params.modulesEnabled}</span></div>
      </div>

      <p>${nextStep}</p>

      <p style="margin-top:22px;font-weight:600;font-size:13px;">Already set up for you</p>
      <ul class="ready">
        <li>Baseline roles with their permissions, so nobody starts with too much access.</li>
        <li>A <strong>Cash on hand</strong> and a <strong>Bank account</strong> under the General Fund, so the first Sunday offering has somewhere to land.</li>
        <li>Only the modules your church was given — unused features stay out of the way.</li>
      </ul>

      <p><a href="${portal}" class="btn">Open the church portal</a></p>

      <p style="font-size:12px;color:#64748b;margin-top:22px;">
        Need a hand? Reply to this message or write to <a href="mailto:${support}" style="color:#315eab;">${support}</a>.
      </p>
    </div>
    <div class="footer">
      Christian Church Operation System &bull; Workspaces
    </div>
  </div>
</body>
</html>`;
}

/* ------------------------------------------------------------------ *
 * Church portal requests: received, alert, declined.
 *
 * These three mails are one conversation with a stranger � a pastor who asked
 * for a portal � so they share one shell rather than repeating the same fifteen
 * lines of CSS three times. The wording stays plain: what happens next, and when.
 * ------------------------------------------------------------------ */

function requestEmailShell(params: { heading: string; subheading: string; body: string }): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f8fa; margin: 0; padding: 24px; color: #172b4d; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
    .header { background: #172b4d; padding: 26px 28px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 18px; font-weight: 600; }
    .header p { margin: 6px 0 0; font-size: 12px; color: #c7d2e4; }
    .content { padding: 28px; line-height: 1.55; font-size: 14px; }
    .info { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin: 18px 0; font-size: 13px; }
    .row { margin-bottom: 8px; }
    .row:last-child { margin-bottom: 0; }
    .label { color: #64748b; display: inline-block; min-width: 130px; }
    .value { font-weight: 500; color: #0f172a; word-break: break-word; }
    .btn { display: inline-block; background: #315eab; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 6px; font-weight: 600; font-size: 13px; margin-top: 6px; }
    .footer { padding: 18px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>${escapeHtml(params.heading)}</h1>
      <p>${escapeHtml(params.subheading)}</p>
    </div>
    <div class="content">
      ${params.body}
    </div>
    <div class="footer">
      Christian Church Operation System &bull; Church portals
    </div>
  </div>
</body>
</html>`;
}

export function portalRequestReceivedSubject(churchName: string): string {
  return `We received your church portal request � ${churchName}`;
}

/** Tells a pastor their application arrived, and what happens next. */
export function buildPortalRequestReceivedEmail(params: {
  churchName: string;
  requesterName: string;
  portalUrl: string;
  requestId: string;
  supportUrl: string;
}): string {
  const name = escapeHtml(params.requesterName || "there");
  const church = escapeHtml(params.churchName);
  const portal = escapeHtml(params.portalUrl);
  const reference = escapeHtml(params.requestId);
  const support = escapeHtml(params.supportUrl);
  return requestEmailShell({
    heading: church,
    subheading: "Your church portal request",
    body: `<p>Hello <strong>${name}</strong>,</p>
      <p>Thank you for asking for a workspace for <strong>${church}</strong>. Your request is in the queue and a person from our team reviews every one of them.</p>
      <div class="info">
        <div class="row"><span class="label">Reference</span><span class="value">${reference}</span></div>
        <div class="row"><span class="label">Reserved address</span><span class="value">${portal}</span></div>
        <div class="row"><span class="label">Review time</span><span class="value">Usually 24 to 48 hours</span></div>
      </div>
      <p>We will write to this address once your church is ready, with the sign-in details for the administrator account.</p>
      <p style="font-size:12px;color:#64748b;margin-top:22px;">
        Need to add something? Reply to this message or write to <a href="mailto:${support}" style="color:#315eab;">${support}</a> and quote the reference above.
      </p>`,
  });
}

export function portalRequestAlertSubject(params: { churchName: string; slug: string }): string {
  return `New church request: ${params.churchName} (${params.slug})`;
}

/** The internal nudge: a request is waiting, with the link that opens it. */
export function buildPortalRequestAlertEmail(params: {
  churchName: string;
  slug: string;
  requesterName: string;
  requesterRole: string;
  requesterEmail: string;
  requesterPhone: string;
  location: string;
  congregationSize: string;
  requestId: string;
  consoleUrl: string;
}): string {
  const church = escapeHtml(params.churchName);
  return requestEmailShell({
    heading: `New request: ${church}`,
    subheading: "Developer console &bull; Portal requests",
    body: `<p><strong>${church}</strong> applied for a portal at <strong>${escapeHtml(params.slug)}</strong>.</p>
      <div class="info">
        <div class="row"><span class="label">Requested by</span><span class="value">${escapeHtml(params.requesterName)} � ${escapeHtml(params.requesterRole)}</span></div>
        <div class="row"><span class="label">Email</span><span class="value">${escapeHtml(params.requesterEmail)}</span></div>
        <div class="row"><span class="label">Phone</span><span class="value">${escapeHtml(params.requesterPhone)}</span></div>
        <div class="row"><span class="label">Location</span><span class="value">${escapeHtml(params.location)}</span></div>
        <div class="row"><span class="label">Congregation</span><span class="value">${escapeHtml(params.congregationSize)}</span></div>
        <div class="row"><span class="label">Reference</span><span class="value">${escapeHtml(params.requestId)}</span></div>
      </div>
      <p><a href="${escapeHtml(params.consoleUrl)}" class="btn">Open the request</a></p>`,
  });
}

export function portalRequestDeclinedSubject(churchName: string): string {
  return `About your church portal request � ${churchName}`;
}

/** A decline that says why, so the pastor is not left guessing. */
export function buildPortalRequestDeclinedEmail(params: {
  churchName: string;
  requesterName: string;
  reason: string;
  supportUrl: string;
}): string {
  const name = escapeHtml(params.requesterName || "there");
  const church = escapeHtml(params.churchName);
  const support = escapeHtml(params.supportUrl);
  return requestEmailShell({
    heading: church,
    subheading: "Church portal request",
    body: `<p>Hello <strong>${name}</strong>,</p>
      <p>We reviewed the request for <strong>${church}</strong> and we are not able to open a workspace for it right now.</p>
      <div class="info">
        <div class="row"><span class="label">Reason</span><span class="value">${escapeHtml(params.reason)}</span></div>
      </div>
      <p>If this looks wrong, or something changes, reply to this message � we would be glad to look again.</p>
      <p style="font-size:12px;color:#64748b;margin-top:22px;">
        You can reach us at <a href="mailto:${support}" style="color:#315eab;">${support}</a>.
      </p>`,
  });
}
export function prayerCrisisAlertSubject(churchName: string): string {
  return `Urgent prayer need - ${churchName}`;
}

/**
 * The alert a pastor gets the moment a crisis need is sent to the pastors' wall.
 *
 * It carries only what the person chose to share with the pastoral team, and the
 * link opens the portal rather than copying the need into an inbox that outlives
 * it.
 */
export function buildPrayerCrisisAlertEmail(params: {
  churchName: string;
  title: string;
  description: string;
  requesterName: string;
  requesterPhone: string;
  portalUrl: string;
}): string {
  const church = escapeHtml(params.churchName);
  return requestEmailShell({
    heading: "An urgent prayer need was sent",
    subheading: `${church} &bull; Pastors only`,
    body: `<p><strong>${escapeHtml(params.title)}</strong></p>
      <p>${escapeHtml(params.description)}</p>
      <div class="info">
        <div class="row"><span class="label">Asked by</span><span class="value">${escapeHtml(params.requesterName)}</span></div>
        <div class="row"><span class="label">Phone</span><span class="value">${escapeHtml(params.requesterPhone)}</span></div>
      </div>
      <p>This need is on the pastors-only wall and is never shown publicly.</p>
      <p><a href="${escapeHtml(params.portalUrl)}" class="btn">Open the prayer vault</a></p>`,
  });
}

/**
 * The notice a Data Protection Officer gets when someone declares an incident.
 *
 * It is deliberately short on detail: the note, the number of sessions that were
 * cut, and who pressed the button. The full account belongs in the incident log,
 * not in an inbox that can be forwarded.
 */
export function privacyBreachSubject(churchName: string): string {
  return `Security incident declared - ${churchName}`;
}

export function buildPrivacyBreachEmail(params: {
  churchName: string;
  note: string;
  sessionsRevoked: number;
  officerName: string;
  reportedBy: string;
  platformUrl: string;
}): string {
  const church = escapeHtml(params.churchName);
  return requestEmailShell({
    heading: "A security incident was declared",
    subheading: `${church} &bull; Data Protection Officer`,
    body: `<p>${escapeHtml(params.officerName) || "Data Protection Officer"}, an incident was declared for ${church}.</p>
      <div class="info">
        <div class="row"><span class="label">What happened</span><span class="value">${escapeHtml(params.note)}</span></div>
        <div class="row"><span class="label">Sessions signed out</span><span class="value">${params.sessionsRevoked}</span></div>
        <div class="row"><span class="label">Declared by</span><span class="value">${escapeHtml(params.reportedBy)}</span></div>
      </div>
      <p>Under NPC Circular 16-03 the National Privacy Commission must be told within 72 hours if personal data was actually exposed, and the people affected must be told in plain words.</p>
      <p><a href="${escapeHtml(params.platformUrl)}" class="btn">Open the privacy screen</a></p>`,
  });
}

/** Tells the church administrators when a large slice of the roll left the building. */
export function largeExportSubject(churchName: string, count: number): string {
  return `Directory export: ${count} member records - ${churchName}`;
}

export function buildLargeExportEmail(params: {
  churchName: string;
  count: number;
  exportedBy: string;
  platformUrl: string;
}): string {
  const church = escapeHtml(params.churchName);
  return requestEmailShell({
    heading: "A large member export was made",
    subheading: `${church} &bull; privacy notice`,
    body: `<p>${church} exported ${params.count} member records from the directory.</p>
      <div class="info">
        <div class="row"><span class="label">Records exported</span><span class="value">${params.count}</span></div>
        <div class="row"><span class="label">Exported by</span><span class="value">${escapeHtml(params.exportedBy)}</span></div>
      </div>
      <p>This notice is sent because an export of more than 50 records is a large movement of personal data. If you did not expect it, sign out the account that made it and declare an incident on the privacy screen.</p>
      <p><a href="${escapeHtml(params.platformUrl)}" class="btn">Open the privacy screen</a></p>`,
  });
}

/** The receipt a person gets when they ask for a correction or an erasure. */
export function dataRequestReceivedSubject(churchName: string): string {
  return `We received your request - ${churchName}`;
}

export function buildDataRequestReceivedEmail(params: {
  churchName: string;
  memberNo: string;
  requestType: string;
}): string {
  const church = escapeHtml(params.churchName);
  const what =
    params.requestType === "erasure"
      ? "erase the personal data held about you"
      : "correct the details held about you";
  return requestEmailShell({
    heading: "Your request was received",
    subheading: `${church} &bull; Data privacy`,
    body: `<p>${church} has received your request to ${escapeHtml(what)}.</p>
      <div class="info">
        <div class="row"><span class="label">Member number</span><span class="value">${escapeHtml(params.memberNo)}</span></div>
      </div>
      <p>A church administrator will review it and act on it. Your member number is kept even if the rest is erased, so the church's records stay consistent.</p>`,
  });
}

/* ------------------------------------------------------------------ *
 * Credentials: the first sign-in, and a password an admin made.
 *
 * Both mails carry a password in clear text, which is the point of them: the
 * person cannot sign in without one. Two rules keep that honest —
 * - it is a temporary password, and the mail says so twice, next to the way to
 *   replace it;
 * - it is never written to the notification ledger, because that table is read
 *   by the console and a password there would outlive the mail.
 * ------------------------------------------------------------------ */

/** The password, set apart so it can be read off a phone and typed. */
function passwordBox(password: string): string {
  return `<div style="margin:14px 0 6px;padding:14px 16px;background:#0f172a;border-radius:6px;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:16px;letter-spacing:1px;text-align:center;word-break:break-all;">${escapeHtml(password)}</div>`;
}

/** The reminders both credential mails share, so neither can forget one. */
const CREDENTIAL_REMINDERS = [
  "Sign in, then change this password in <strong>Settings</strong> — it is temporary.",
  "Keep this message to yourself. Anybody who reads it can sign in as you.",
  "Bookmark your sign-in address so you do not have to hunt for it later.",
] as const;

function credentialRemindersHtml(): string {
  return `<p style="margin:22px 0 8px;font-weight:600;font-size:13px;color:#0f172a;">Three reminders</p>
      <ol style="margin:0;padding-left:18px;font-size:13px;color:#334155;line-height:1.7;">
        ${CREDENTIAL_REMINDERS.map((line) => `<li>${line}</li>`).join("\n        ")}
      </ol>`;
}

function credentialRemindersText(): string {
  return [
    "Three reminders:",
    "1. Sign in, then change this password in Settings - it is temporary.",
    "2. Keep this message to yourself. Anybody who reads it can sign in as you.",
    "3. Bookmark your sign-in address so you do not have to hunt for it later.",
  ].join("\n");
}

/**
 * The first message a person receives when their portal account is created.
 *
 * It carries the sign-in address, the email and the generated password together,
 * because a welcome without credentials is a message that only makes somebody
 * ask how to get in.
 */
export function portalWelcomeSubject(churchName: string): string {
  return `Welcome to ${churchName} - your sign-in details`;
}

export function buildPortalWelcomeEmail(params: {
  churchName: string;
  fullName: string;
  email: string;
  password: string;
  loginUrl: string;
  roleName: string;
  supportEmail: string;
}): string {
  const church = escapeHtml(params.churchName);
  const name = escapeHtml(params.fullName || "friend");
  const login = escapeHtml(params.loginUrl);
  const support = escapeHtml(params.supportEmail);
  return requestEmailShell({
    heading: "Your church portal account is ready",
    subheading: `${church} &bull; sign-in details`,
    body: `<p>Hello <strong>${name}</strong>,</p>
      <p>${church} has given you an account on its church portal. Below is everything you need for your first sign-in.</p>

      <div class="info">
        <div class="row"><span class="label">Sign-in address</span><span class="value">${login}</span></div>
        <div class="row"><span class="label">Email</span><span class="value">${escapeHtml(params.email)}</span></div>
        <div class="row"><span class="label">Your role</span><span class="value">${escapeHtml(params.roleName)}</span></div>
      </div>

      <p style="margin-bottom:0;font-size:13px;color:#334155;">Your temporary password</p>
      ${passwordBox(params.password)}

      <p><a href="${login}" class="btn">Sign in and change it</a></p>

      ${credentialRemindersHtml()}

      <p style="font-size:12px;color:#64748b;margin-top:22px;">
        Stuck? Write to <a href="mailto:${support}" style="color:#315eab;">${support}</a> and a person will answer.
      </p>`,
  });
}

export function portalWelcomeText(params: {
  churchName: string;
  fullName: string;
  email: string;
  password: string;
  loginUrl: string;
  roleName: string;
  supportEmail: string;
}): string {
  return [
    `Hello ${params.fullName || "friend"},`,
    "",
    `${params.churchName} has given you an account on its church portal.`,
    "",
    `Sign-in address: ${params.loginUrl}`,
    `Email: ${params.email}`,
    `Your role: ${params.roleName}`,
    `Temporary password: ${params.password}`,
    "",
    credentialRemindersText(),
    "",
    `Stuck? Write to ${params.supportEmail} and a person will answer.`,
    "",
    "Christian Church Operation System",
  ].join("\n");
}

/**
 * Sent when an administrator makes a new password for somebody.
 *
 * The person may not have asked for this, so the mail names who did it and when,
 * and says what to do if it was not expected — the same honesty the
 * password-changed notice uses, with the password added because it is new.
 */
export function generatedPasswordSubject(churchName: string): string {
  return `Your new ${churchName} password`;
}

export function buildGeneratedPasswordEmail(params: {
  churchName: string;
  fullName: string;
  email: string;
  password: string;
  loginUrl: string;
  generatedBy: string;
  timestamp: string;
  supportEmail: string;
}): string {
  const church = escapeHtml(params.churchName);
  const name = escapeHtml(params.fullName || "friend");
  const login = escapeHtml(params.loginUrl);
  const support = escapeHtml(params.supportEmail);
  return requestEmailShell({
    heading: "A new password was generated for you",
    subheading: `${church} &bull; sign-in details`,
    body: `<p>Hello <strong>${name}</strong>,</p>
      <p>An administrator of ${church} generated a new password for your church portal account.</p>

      <div class="info">
        <div class="row"><span class="label">Sign-in address</span><span class="value">${login}</span></div>
        <div class="row"><span class="label">Email</span><span class="value">${escapeHtml(params.email)}</span></div>
        <div class="row"><span class="label">Generated by</span><span class="value">${escapeHtml(params.generatedBy)}</span></div>
        <div class="row"><span class="label">When</span><span class="value">${escapeHtml(params.timestamp)}</span></div>
      </div>

      <p style="margin-bottom:0;font-size:13px;color:#334155;">Your new temporary password</p>
      ${passwordBox(params.password)}

      <p><a href="${login}" class="btn">Sign in and change it</a></p>

      ${credentialRemindersHtml()}

      <p style="font-size:12px;color:#64748b;margin-top:22px;">
        If you did not expect this, write to <a href="mailto:${support}" style="color:#315eab;">${support}</a> before you sign in.
      </p>`,
  });
}

export function generatedPasswordText(params: {
  churchName: string;
  fullName: string;
  email: string;
  password: string;
  loginUrl: string;
  generatedBy: string;
  timestamp: string;
  supportEmail: string;
}): string {
  return [
    `Hello ${params.fullName || "friend"},`,
    "",
    `An administrator of ${params.churchName} generated a new password for your church portal account.`,
    "",
    `Sign-in address: ${params.loginUrl}`,
    `Email: ${params.email}`,
    `Generated by: ${params.generatedBy}`,
    `When: ${params.timestamp}`,
    `New temporary password: ${params.password}`,
    "",
    credentialRemindersText(),
    "",
    `If you did not expect this, write to ${params.supportEmail} before you sign in.`,
    "",
    "Christian Church Operation System",
  ].join("\n");
}

/* ------------------------------------------------------------------ *
 * Inbound mail carried to the owner.
 *
 * Nobody logs in to read `support@coss.life`, so the message itself travels to
 * the inbox that is actually opened. The reply address is set by the caller, so
 * answering from that inbox writes back to the person who asked, not to a robot.
 * ------------------------------------------------------------------ */

export function buildSupportForwardEmail(params: {
  fromName: string;
  fromAddress: string;
  toAddresses: string[];
  subject: string;
  receivedAt: string;
  body: string;
}): string {
  const from = escapeHtml(params.fromAddress);
  const name = escapeHtml(params.fromName);
  const to = escapeHtml(params.toAddresses.join(", "));
  const original = escapeHtml(params.body).replace(/\n/g, "<br>");
  return requestEmailShell({
    heading: "Support mail forwarded",
    subheading: "support@coss.life",
    body: `<p>A message arrived at the platform support address and was carried here.</p>
      <div class="info">
        <div class="row"><span class="label">From</span><span class="value">${name ? `${name} &lt;${from}&gt;` : from}</span></div>
        <div class="row"><span class="label">To</span><span class="value">${to}</span></div>
        <div class="row"><span class="label">Subject</span><span class="value">${escapeHtml(params.subject || "(no subject)")}</span></div>
        <div class="row"><span class="label">Received</span><span class="value">${escapeHtml(params.receivedAt)}</span></div>
      </div>
      <p style="font-weight:600;font-size:13px;margin-bottom:6px;">The message</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:14px;font-size:13px;line-height:1.6;color:#0f172a;">${original || "(the message had no text)"}</div>
      <p style="font-size:12px;color:#64748b;margin-top:18px;">Press reply and your answer goes straight to ${from}.</p>`,
  });
}

export function supportForwardText(params: {
  fromName: string;
  fromAddress: string;
  toAddresses: string[];
  subject: string;
  receivedAt: string;
  body: string;
}): string {
  return [
    "A message arrived at support@coss.life and was carried here.",
    "",
    `From: ${params.fromName ? `${params.fromName} <${params.fromAddress}>` : params.fromAddress}`,
    `To: ${params.toAddresses.join(", ")}`,
    `Subject: ${params.subject || "(no subject)"}`,
    `Received: ${params.receivedAt}`,
    "",
    "--- The message ---",
    params.body || "(the message had no text)",
    "",
    "Press reply and your answer goes straight to the sender.",
  ].join("\n");
}
