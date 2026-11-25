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
