export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildTransactionalHtmlShell(params: {
  title: string;
  preheader?: string;
  bodyHtml: string;
  footerNote?: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safePreheader = params.preheader ? escapeHtml(params.preheader) : safeTitle;
  const safeFooter = params.footerNote
    ? escapeHtml(params.footerNote)
    : 'Oven Xpress — Food Square, Lovely Professional University, Phagwara, Punjab';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f6f4f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1917;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${safePreheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f4f1;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:14px;border:1px solid #e7e5e4;overflow:hidden;">
            <tr>
              <td style="background-color:#130d0b;padding:18px 24px;border-bottom:3px solid #f4511e;">
                <span style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">Oven Xpress</span>
                <span style="display:block;font-size:12px;color:#d6d3d1;margin-top:2px;">Food Square Campus Kitchen</span>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;font-size:15px;line-height:1.6;color:#292524;">
                ${params.bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px;background-color:#fafaf9;border-top:1px solid #e7e5e4;font-size:12px;line-height:1.5;color:#78716c;">
                ${safeFooter}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildPasswordResetEmail(params: {
  recipientName?: string | null;
  resetUrl: string;
  expiresMinutes?: number;
}): { subject: string; html: string; text: string } {
  const greetingName = params.recipientName?.trim()
    ? escapeHtml(params.recipientName.trim())
    : 'there';
  const safeUrl = escapeHtml(params.resetUrl);
  const expiresMinutes = params.expiresMinutes ?? 15;

  const subject = 'Reset your Oven Xpress password';
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#1c1917;">Reset your password</h1>
    <p style="margin:0 0 14px;">Hi ${greetingName},</p>
    <p style="margin:0 0 18px;">
      We received a request to reset the password for your Oven Xpress account.
      Use the button below within <strong>${expiresMinutes} minutes</strong> to choose a new password.
    </p>
    <p style="margin:0 0 20px;">
      <a href="${safeUrl}" style="display:inline-block;background-color:#f4511e;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:12px 22px;border-radius:8px;">
        Reset Password
      </a>
    </p>
    <p style="margin:0 0 8px;font-size:13px;color:#57534e;">
      Or copy and paste this link into your browser:
    </p>
    <p style="margin:0 0 18px;font-size:12px;word-break:break-all;color:#44403c;background-color:#f5f5f4;padding:10px 12px;border-radius:6px;border:1px solid #e7e5e4;">
      ${safeUrl}
    </p>
    <p style="margin:0;font-size:13px;color:#78716c;">
      If you did not request a password reset, you can safely ignore this email — your password will remain unchanged.
    </p>
  `;

  const html = buildTransactionalHtmlShell({
    title: subject,
    preheader: `Reset your Oven Xpress password within ${expiresMinutes} minutes.`,
    bodyHtml,
  });

  const text = [
    `Hi ${params.recipientName?.trim() || 'there'},`,
    '',
    `Reset your Oven Xpress password using the link below (expires in ${expiresMinutes} minutes):`,
    params.resetUrl,
    '',
    'If you did not request a password reset, please ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

export function buildEmailVerificationEmail(params: {
  recipientName?: string | null;
  verifyUrl: string;
  expiresHours?: number;
}): { subject: string; html: string; text: string } {
  const greetingName = params.recipientName?.trim()
    ? escapeHtml(params.recipientName.trim())
    : 'there';
  const safeUrl = escapeHtml(params.verifyUrl);
  const expiresHours = params.expiresHours ?? 24;

  const subject = 'Verify your Oven Xpress email address';
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#1c1917;">Verify your email address</h1>
    <p style="margin:0 0 14px;">Hi ${greetingName},</p>
    <p style="margin:0 0 18px;">
      Confirm your email address for Oven Xpress so you can keep your account secure and unlock verified campus offers.
      This link remains active for <strong>${expiresHours} hours</strong>.
    </p>
    <p style="margin:0 0 20px;">
      <a href="${safeUrl}" style="display:inline-block;background-color:#f4511e;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:12px 22px;border-radius:8px;">
        Verify Email Address
      </a>
    </p>
    <p style="margin:0 0 8px;font-size:13px;color:#57534e;">
      Or copy and paste this link into your browser:
    </p>
    <p style="margin:0 0 18px;font-size:12px;word-break:break-all;color:#44403c;background-color:#f5f5f4;padding:10px 12px;border-radius:6px;border:1px solid #e7e5e4;">
      ${safeUrl}
    </p>
    <p style="margin:0;font-size:13px;color:#78716c;">
      If you did not request verification, no action is needed.
    </p>
  `;

  const html = buildTransactionalHtmlShell({
    title: subject,
    preheader: 'Confirm your Oven Xpress email address.',
    bodyHtml,
  });

  const text = [
    `Hi ${params.recipientName?.trim() || 'there'},`,
    '',
    `Verify your Oven Xpress email address using the link below (expires in ${expiresHours} hours):`,
    params.verifyUrl,
    '',
    'If you did not request this email, please ignore it.',
  ].join('\n');

  return { subject, html, text };
}

export function buildSecurityAlertEmail(params: {
  recipientName?: string | null;
  subject: string;
  headline: string;
  summary: string;
  targetName: string;
  targetEmail: string;
  targetRole: string;
  attemptCount: number;
  actionTaken: string;
  systemDetails: {
    ipAddress: string;
    geoLocation: string;
    deviceLabel: string;
    portal: string;
    capturedAtIst: string;
    userAgent: string;
    screenResolution?: string | null;
    clientTimezone?: string | null;
    clientLanguage?: string | null;
  };
  actionUrl?: string;
}): { subject: string; html: string; text: string } {
  const greetingName = params.recipientName?.trim()
    ? escapeHtml(params.recipientName.trim())
    : 'there';
  const safeHeadline = escapeHtml(params.headline);
  const safeSummary = escapeHtml(params.summary);
  const safeTargetName = escapeHtml(params.targetName);
  const safeTargetEmail = escapeHtml(params.targetEmail);
  const safeTargetRole = escapeHtml(params.targetRole);
  const safeActionTaken = escapeHtml(params.actionTaken);
  const sd = params.systemDetails;

  const rows: Array<[string, string]> = [
    ['Account', `${params.targetName} (${params.targetEmail}) — ${params.targetRole}`],
    ['Failed Attempts', String(params.attemptCount)],
    ['Action Taken', params.actionTaken],
    ['Timestamp (IST)', sd.capturedAtIst],
    ['Portal', sd.portal],
    ['IP Address', sd.ipAddress],
    ['Location', sd.geoLocation],
    ['Device / OS', sd.deviceLabel],
    ['Screen / Timezone', `${sd.screenResolution || '—'} · ${sd.clientTimezone || '—'} (${sd.clientLanguage || '—'})`],
    ['User-Agent', sd.userAgent],
  ];

  const tableRowsHtml = rows
    .map(
      ([label, val]) => `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e7e5e4;font-size:12px;font-weight:700;color:#57534e;width:140px;vertical-align:top;">${escapeHtml(label)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e7e5e4;font-size:12px;color:#1c1917;word-break:break-word;">${escapeHtml(val)}</td>
        </tr>`
    )
    .join('');

  const ctaHtml = params.actionUrl
    ? `<p style="margin:20px 0 0;">
        <a href="${escapeHtml(params.actionUrl)}" style="display:inline-block;background-color:#dc2626;color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;padding:10px 18px;border-radius:8px;">
          Review Security Activity
        </a>
      </p>`
    : '';

  const bodyHtml = `
    <div style="margin:0 0 14px;padding:10px 12px;border-radius:8px;background-color:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px;font-weight:700;">
      Security Alert — ${safeHeadline}
    </div>
    <p style="margin:0 0 12px;">Hi ${greetingName},</p>
    <p style="margin:0 0 16px;">${safeSummary}</p>
    <p style="margin:0 0 12px;font-size:13px;color:#44403c;">
      <strong>Account:</strong> ${safeTargetName} (${safeTargetEmail}) · <strong>Role:</strong> ${safeTargetRole}<br/>
      <strong>Action:</strong> ${safeActionTaken}
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e7e5e4;border-radius:8px;border-collapse:collapse;background-color:#fafaf9;">
      ${tableRowsHtml}
    </table>
    ${ctaHtml}
  `;

  const html = buildTransactionalHtmlShell({
    title: params.subject,
    preheader: params.summary,
    bodyHtml,
  });

  const text = [
    `SECURITY ALERT: ${params.headline}`,
    '',
    `Hi ${params.recipientName?.trim() || 'there'},`,
    '',
    params.summary,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(params.actionUrl ? ['', `Review Security Activity: ${params.actionUrl}`] : []),
  ].join('\n');

  return { subject: params.subject, html, text };
}
