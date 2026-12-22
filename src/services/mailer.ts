import nodemailer from 'nodemailer';

export interface InviteEmailPayload {
  toEmail: string;
  recipientName?: string;
  roleName: string;
  verificationCode: string;
  invitedByEmail: string;
  adminUrl?: string;
}

export interface EmailDispatchResult {
  emailSent: boolean;
  requiresEmailProvider: boolean;
  provider: 'gmail_smtp' | 'resend' | 'none';
  senderEmail: string;
  message: string;
}

const DEFAULT_LEAGUE_SENDER_EMAIL = 'itexleague@gmail.com';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getLeagueSenderEmail(): string {
  return (process.env['GMAIL_USER'] || DEFAULT_LEAGUE_SENDER_EMAIL).trim().toLowerCase();
}

function getGmailSmtpConfig(): { user: string; pass: string } | null {
  const pass = (process.env['GMAIL_APP_PASSWORD'] || process.env['SMTP_PASS'] || '').replace(/\s+/g, '').trim();
  if (!pass) return null;
  const user = (process.env['GMAIL_USER'] || process.env['SMTP_USER'] || DEFAULT_LEAGUE_SENDER_EMAIL).trim();
  return { user, pass };
}

async function dispatchEmail(opts: {
  to: string[];
  subject: string;
  html: string;
  text: string;
}): Promise<{
  ok: boolean;
  provider: 'gmail_smtp' | 'resend' | 'none';
  requiresProvider: boolean;
  senderEmail: string;
  errorDetail?: string;
}> {
  const senderEmail = getLeagueSenderEmail();
  const gmail = getGmailSmtpConfig();

  // 1. Direct Gmail SMTP transport (sends directly from itexleague@gmail.com to any recipient)
  if (gmail) {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env['SMTP_HOST'] || 'smtp.gmail.com',
        port: Number(process.env['SMTP_PORT'] || 465),
        secure: Number(process.env['SMTP_PORT'] || 465) === 465,
        auth: {
          user: gmail.user,
          pass: gmail.pass,
        },
      });
      await transporter.sendMail({
        from: `ITEX League <${gmail.user}>`,
        to: opts.to.join(', '),
        replyTo: senderEmail,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      });
      return {
        ok: true,
        provider: 'gmail_smtp',
        requiresProvider: false,
        senderEmail: gmail.user,
      };
    } catch (err) {
      console.error('Gmail SMTP dispatch failed:', err);
      const msg = err instanceof Error ? err.message : 'Gmail SMTP authentication/delivery failed.';
      // Fall through to Resend if RESEND_API_KEY is also present; otherwise report Gmail SMTP error
      const hasResend = Boolean((process.env['RESEND_API_KEY'] || '').trim());
      if (!hasResend) {
        return {
          ok: false,
          provider: 'gmail_smtp',
          requiresProvider: false,
          senderEmail: gmail.user,
          errorDetail: msg,
        };
      }
    }
  }

  // 2. Resend API fallback with itexleague@gmail.com reply-to and safe sender formatting
  const apiKey = (process.env['RESEND_API_KEY'] || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      provider: 'none',
      requiresProvider: true,
      senderEmail,
      errorDetail:
        'Configure GMAIL_APP_PASSWORD (for itexleague@gmail.com) or RESEND_API_KEY in environment secrets.',
    };
  }

  const configuredFrom = (process.env['EMAIL_FROM'] || '').trim();
  const safeResendFrom = `ITEX League (${senderEmail}) <onboarding@resend.dev>`;
  const primaryFrom =
    configuredFrom && !configuredFrom.toLowerCase().includes('@gmail.com')
      ? configuredFrom
      : safeResendFrom;

  const sendViaResend = async (fromAddr: string) =>
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddr,
        reply_to: senderEmail,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      }),
    });

  try {
    let res = await sendViaResend(primaryFrom);
    if (!res.ok && primaryFrom !== safeResendFrom) {
      res = await sendViaResend(safeResendFrom);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Resend API email failure:', res.status, errText);
      let detail = `Email provider returned HTTP ${res.status}.`;
      try {
        const parsed = JSON.parse(errText) as { message?: string };
        if (typeof parsed?.message === 'string' && parsed.message.trim()) {
          detail = parsed.message.trim();
        }
      } catch {
        // ignore JSON parse failure
      }
      if (detail.toLowerCase().includes('testing emails') || res.status === 403) {
        detail = `${detail} Add GMAIL_APP_PASSWORD for ${senderEmail} in Secrets to send codes to external Co-Admin emails without Resend domain verification.`;
      }
      return {
        ok: false,
        provider: 'resend',
        requiresProvider: false,
        senderEmail,
        errorDetail: detail,
      };
    }

    return {
      ok: true,
      provider: 'resend',
      requiresProvider: false,
      senderEmail,
    };
  } catch (err) {
    console.error('Failed network call to email provider:', err);
    return {
      ok: false,
      provider: 'resend',
      requiresProvider: false,
      senderEmail,
      errorDetail: 'Network request to email provider failed.',
    };
  }
}

export async function sendAdminInviteEmail(payload: InviteEmailPayload): Promise<EmailDispatchResult> {
  const senderEmail = getLeagueSenderEmail();
  const appUrl = (payload.adminUrl || process.env['APP_URL'] || '').replace(/\/+$/, '');
  const adminLink = appUrl ? `${appUrl}/admin` : '/admin';
  const roleLabel = payload.roleName.replace(/_/g, ' ');
  const greeting = payload.recipientName ? `Hello ${escapeHtml(payload.recipientName)},` : 'Hello,';
  const safeCode = escapeHtml(payload.verificationCode);

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0b1220; color: #f8fafc; border-radius: 12px; border: 1px solid #1e3a6b;">
      <h2 style="margin: 0 0 12px; color: #f5c518;">ITEX League Co-Admin Verification Code</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1;">${greeting}</p>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1;">
        <strong>${escapeHtml(payload.invitedByEmail)}</strong> invited you as a <strong>${escapeHtml(roleLabel)}</strong> on the ITEX League Administration Portal.
      </p>
      <div style="margin: 20px 0; padding: 16px; background: #131f37; border: 1px solid #2b3c5d; border-radius: 10px; text-align: center;">
        <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">Unique 6-Digit Verification Code</div>
        <div style="font-size: 32px; font-weight: 800; letter-spacing: 7px; color: #f5c518;">${safeCode}</div>
        <div style="font-size: 12px; color: #94a3b8; margin-top: 8px;">Expires in 15 minutes</div>
      </div>
      <p style="font-size: 13px; color: #94a3b8;">
        Open the Admin Portal (<a href="${escapeHtml(adminLink)}" style="color: #60a5fa;">${escapeHtml(adminLink)}</a>), select <strong>Accept Co-Admin Invite</strong>, enter this code, verify the security check, and set your password.
      </p>
      <p style="font-size: 11px; color: #64748b; margin-top: 16px; border-top: 1px solid #1e293b; padding-top: 10px;">
        Official ITEX League sender: ${escapeHtml(senderEmail)}
      </p>
    </div>
  `;

  const text = [
    payload.recipientName ? `Hello ${payload.recipientName},` : 'Hello,',
    '',
    `${payload.invitedByEmail} invited you as ${roleLabel} on the ITEX League Administration Portal.`,
    `Your unique 6-digit verification code is: ${payload.verificationCode}`,
    'Expires in 15 minutes.',
    '',
    `Admin Portal: ${adminLink}`,
    `Official ITEX League sender: ${senderEmail}`,
  ].join('\n');

  const res = await dispatchEmail({
    to: [payload.toEmail],
    subject: 'ITEX League Co-Admin Verification Code',
    html,
    text,
  });

  if (!res.ok) {
    return {
      emailSent: false,
      requiresEmailProvider: res.requiresProvider,
      provider: res.provider,
      senderEmail: res.senderEmail,
      message: `Invite saved with a new random code, but email could not be delivered from ${res.senderEmail}: ${res.errorDetail}`,
    };
  }

  return {
    emailSent: true,
    requiresEmailProvider: false,
    provider: res.provider,
    senderEmail: res.senderEmail,
    message: `Random 6-digit verification code sent from ${res.senderEmail} to ${payload.toEmail}.`,
  };
}

export interface AppReviewEmailPayload {
  toEmails: string[];
  rating: number;
  reviewerName?: string;
  performanceAreas: string[];
  feedback?: string;
  appPlatform: string;
  activeUsageHours: number;
  submittedAt: Date | string;
  adminUrl?: string;
}

export async function sendAppReviewEmail(payload: AppReviewEmailPayload): Promise<EmailDispatchResult> {
  const senderEmail = getLeagueSenderEmail();
  const recipients = Array.from(
    new Set(
      payload.toEmails
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  );

  if (recipients.length === 0) {
    return {
      emailSent: false,
      requiresEmailProvider: false,
      provider: 'none',
      senderEmail,
      message: 'No valid Super Admin recipient email configured.',
    };
  }

  const starsFilled = Math.min(5, Math.max(1, Math.round(payload.rating)));
  const starsText = '★'.repeat(starsFilled) + '☆'.repeat(5 - starsFilled);
  const safeName = escapeHtml(payload.reviewerName?.trim() || 'Anonymous Fan');
  const safePlatform = escapeHtml((payload.appPlatform || 'web').toUpperCase());
  const safeFeedback = escapeHtml(payload.feedback?.trim() || 'No written comment provided.');
  const appUrl = (payload.adminUrl || process.env['APP_URL'] || '').replace(/\/+$/, '');
  const adminLink = appUrl ? `${appUrl}/admin` : '/admin';
  const safeDate = escapeHtml(
    new Date(payload.submittedAt).toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  );

  const areasHtml =
    payload.performanceAreas.length > 0
      ? payload.performanceAreas
          .map(
            (area) =>
              `<span style="display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;border-radius:6px;background:#1e3a6b;color:#bfdbfe;font-size:12px;font-weight:600;">${escapeHtml(area)}</span>`
          )
          .join('')
      : '<span style="color:#94a3b8;font-size:12px;">None selected</span>';

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #071428; color: #f8fafc; border-radius: 14px; border: 1px solid #1e3a6b;">
      <h2 style="margin: 0 0 6px; color: #f5c518; font-size: 20px;">New ITEX League App Review</h2>
      <p style="margin: 0 0 18px; font-size: 13px; color: #94a3b8;">Submitted on ${safeDate}</p>

      <div style="padding: 16px; background: #0e2242; border: 1px solid #1e3a6b; border-radius: 10px; margin-bottom: 16px;">
        <div style="font-size: 26px; letter-spacing: 3px; color: #f5c518; line-height: 1;">${starsText}</div>
        <div style="font-size: 14px; font-weight: 700; color: #ffffff; margin-top: 6px;">${starsFilled} / 5 Stars</div>
        <div style="font-size: 12px; color: #cbd5e1; margin-top: 8px;">
          <strong>From:</strong> ${safeName} &nbsp;·&nbsp;
          <strong>Platform:</strong> ${safePlatform} &nbsp;·&nbsp;
          <strong>Active usage:</strong> ${Math.max(0, Math.round(payload.activeUsageHours || 0))}h
        </div>
      </div>

      <div style="margin-bottom: 16px;">
        <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 6px;">Areas Mentioned</div>
        <div>${areasHtml}</div>
      </div>

      <div style="margin-bottom: 20px;">
        <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 6px;">User Feedback &amp; Suggestions</div>
        <div style="padding: 14px; background: #050e1e; border-radius: 10px; border: 1px solid #1a3563; font-size: 14px; line-height: 1.6; color: #e2e8f0; white-space: pre-wrap;">${safeFeedback}</div>
      </div>

      <p style="margin: 0; font-size: 12px; color: #94a3b8;">
        Review all ratings inside the <a href="${escapeHtml(adminLink)}" style="color: #60a5fa; font-weight: 600;">ITEX Admin Portal &rarr; App Reviews</a>.
      </p>
    </div>
  `;

  const text = [
    `New ITEX League App Review (${starsFilled}/5 stars)`,
    `From: ${payload.reviewerName?.trim() || 'Anonymous Fan'}`,
    `Platform: ${payload.appPlatform || 'web'} | Active usage: ${Math.max(0, Math.round(payload.activeUsageHours || 0))}h`,
    `Areas: ${payload.performanceAreas.join(', ') || 'None selected'}`,
    '',
    'Feedback:',
    payload.feedback?.trim() || 'No written comment provided.',
    '',
    `Open Admin Portal: ${adminLink}`,
  ].join('\n');

  const res = await dispatchEmail({
    to: recipients,
    subject: `ITEX App Review: ${starsFilled}/5 Stars (${payload.reviewerName?.trim() || 'Anonymous Fan'})`,
    html,
    text,
  });

  if (!res.ok) {
    return {
      emailSent: false,
      requiresEmailProvider: res.requiresProvider,
      provider: res.provider,
      senderEmail: res.senderEmail,
      message: res.errorDetail || 'Review saved in database, but email delivery failed.',
    };
  }

  return {
    emailSent: true,
    requiresEmailProvider: false,
    provider: res.provider,
    senderEmail: res.senderEmail,
    message: `Review emailed to ${recipients.join(', ')}.`,
  };
}

export interface ChatPasswordResetEmailPayload {
  toEmail: string;
  recipientName?: string;
  verificationCode: string;
  appUrl?: string;
}

export async function sendChatPasswordResetEmail(
  payload: ChatPasswordResetEmailPayload
): Promise<EmailDispatchResult> {
  const safeName = escapeHtml(payload.recipientName?.trim() || 'Fan');
  const safeCode = escapeHtml(payload.verificationCode);
  const appUrl = (payload.appUrl || process.env['APP_URL'] || '').replace(/\/+$/, '');
  const homeLink = appUrl || '/';

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #071428; color: #f8fafc; border-radius: 14px; border: 1px solid #1e3a6b;">
      <h2 style="margin: 0 0 10px; color: #f5c518; font-size: 20px;">ITEX League Account Recovery</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0 0 12px;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0 0 16px;">
        We received a request to recover your Live Chat account. Enter the 6-digit code below:
      </p>
      <div style="margin: 20px 0; padding: 18px; background: #0e2242; border: 1px solid #2b4c80; border-radius: 10px; text-align: center;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">6-Digit Recovery Code</div>
        <div style="font-size: 32px; font-weight: 800; letter-spacing: 7px; color: #f5c518;">${safeCode}</div>
        <div style="font-size: 12px; color: #94a3b8; margin-top: 8px;">Expires in 15 minutes</div>
      </div>
      <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; margin: 0;">
        Return to <a href="${escapeHtml(homeLink)}" style="color: #60a5fa;">ITEX League</a> to enter this code.
      </p>
    </div>
  `;

  const text = [
    `Hello ${payload.recipientName?.trim() || 'Fan'},`,
    '',
    `Your 6-digit recovery code is: ${payload.verificationCode}`,
    'This code expires in 15 minutes.',
  ].join('\n');

  const res = await dispatchEmail({
    to: [payload.toEmail],
    subject: 'ITEX League Recovery Code',
    html,
    text,
  });

  if (!res.ok) {
    return {
      emailSent: false,
      requiresEmailProvider: res.requiresProvider,
      provider: res.provider,
      senderEmail: res.senderEmail,
      message: res.errorDetail || 'Failed sending recovery email.',
    };
  }

  return {
    emailSent: true,
    requiresEmailProvider: false,
    provider: res.provider,
    senderEmail: res.senderEmail,
    message: `6-digit recovery code sent from ${res.senderEmail} to ${payload.toEmail}.`,
  };
}
