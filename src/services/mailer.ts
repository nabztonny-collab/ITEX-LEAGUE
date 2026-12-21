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
  provider: 'resend' | 'none';
  message: string;
}

export async function sendAdminInviteEmail(payload: InviteEmailPayload): Promise<EmailDispatchResult> {
  const apiKey = (process.env['RESEND_API_KEY'] || '').trim();
  const fromAddress = (process.env['EMAIL_FROM'] || 'ITEX League Admin <onboarding@resend.dev>').trim();

  if (!apiKey) {
    return {
      emailSent: false,
      requiresEmailProvider: true,
      provider: 'none',
      message:
        'Invitation saved, but automatic email delivery requires RESEND_API_KEY in environment secrets. Configure RESEND_API_KEY to send 6-digit verification codes by email.',
    };
  }

  const appUrl = (payload.adminUrl || process.env['APP_URL'] || '').replace(/\/+$/, '');
  const adminLink = appUrl ? `${appUrl}/admin` : '/admin';
  const roleLabel = payload.roleName.replace(/_/g, ' ');
  const greeting = payload.recipientName ? `Hello ${payload.recipientName},` : 'Hello,';

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0b1220; color: #f8fafc; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #f5c518;">ITEX League Administration Invitation</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1;">${greeting}</p>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1;">
        <strong>${payload.invitedByEmail}</strong> invited you as a <strong>${roleLabel}</strong> on the ITEX League Administration Portal.
      </p>
      <div style="margin: 20px 0; padding: 16px; background: #131f37; border: 1px solid #2b3c5d; border-radius: 10px; text-align: center;">
        <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">6-Digit Verification Code</div>
        <div style="font-size: 30px; font-weight: 800; letter-spacing: 6px; color: #f5c518;">${payload.verificationCode}</div>
        <div style="font-size: 12px; color: #94a3b8; margin-top: 8px;">Expires in 15 minutes</div>
      </div>
      <p style="font-size: 13px; color: #94a3b8;">
        Open the Admin Portal (<a href="${adminLink}" style="color: #60a5fa;">${adminLink}</a>), select <strong>Accept Co-Admin Invite</strong>, enter this code, verify the security check, and set your password.
      </p>
    </div>
  `;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [payload.toEmail],
        subject: 'ITEX League Co-Admin Invitation & Verification Code',
        html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Resend API email failure:', res.status, errText);
      return {
        emailSent: false,
        requiresEmailProvider: false,
        provider: 'resend',
        message: `Invitation created, but email provider returned HTTP ${res.status}. Verify RESEND_API_KEY and EMAIL_FROM domain settings.`,
      };
    }

    return {
      emailSent: true,
      requiresEmailProvider: false,
      provider: 'resend',
      message: `6-digit verification code sent via email to ${payload.toEmail}.`,
    };
  } catch (err) {
    console.error('Failed sending invite email:', err);
    return {
      emailSent: false,
      requiresEmailProvider: false,
      provider: 'resend',
      message: 'Invitation created, but network request to email provider failed.',
    };
  }
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  const apiKey = (process.env['RESEND_API_KEY'] || '').trim();
  const fromAddress = (process.env['EMAIL_FROM'] || 'ITEX League Admin <onboarding@resend.dev>').trim();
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
      message: 'No valid Super Admin recipient email configured.',
    };
  }

  if (!apiKey) {
    return {
      emailSent: false,
      requiresEmailProvider: true,
      provider: 'none',
      message: 'Review saved in database. Configure RESEND_API_KEY to deliver review emails to Super Admins.',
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
        Review all ratings inside the <a href="${adminLink}" style="color: #60a5fa; font-weight: 600;">ITEX Admin Portal &rarr; App Reviews</a>.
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

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: recipients,
        subject: `ITEX App Review: ${starsFilled}/5 Stars (${payload.reviewerName?.trim() || 'Anonymous Fan'})`,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Resend API review email failure:', res.status, errText);
      return {
        emailSent: false,
        requiresEmailProvider: false,
        provider: 'resend',
        message: `Email provider returned HTTP ${res.status}.`,
      };
    }

    return {
      emailSent: true,
      requiresEmailProvider: false,
      provider: 'resend',
      message: `Review emailed to ${recipients.join(', ')}.`,
    };
  } catch (err) {
    console.error('Failed sending app review email:', err);
    return {
      emailSent: false,
      requiresEmailProvider: false,
      provider: 'resend',
      message: 'Network request to email provider failed.',
    };
  }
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
  const apiKey = (process.env['RESEND_API_KEY'] || '').trim();
  const fromAddress = (process.env['EMAIL_FROM'] || 'ITEX League <onboarding@resend.dev>').trim();

  if (!apiKey) {
    return {
      emailSent: false,
      requiresEmailProvider: true,
      provider: 'none',
      message:
        'Password reset email delivery requires RESEND_API_KEY in server environment secrets. Please configure RESEND_API_KEY and EMAIL_FROM to send 6-digit recovery codes.',
    };
  }

  const safeName = escapeHtml(payload.recipientName?.trim() || 'Fan');
  const safeCode = escapeHtml(payload.verificationCode);
  const appUrl = (payload.appUrl || process.env['APP_URL'] || '').replace(/\/+$/, '');
  const homeLink = appUrl || '/';

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #071428; color: #f8fafc; border-radius: 14px; border: 1px solid #1e3a6b;">
      <h2 style="margin: 0 0 10px; color: #f5c518; font-size: 20px;">ITEX League Account Recovery</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0 0 12px;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0 0 16px;">
        We received a request to reset your Live Chat password. Enter the 6-digit code below to set a new password and recover your account:
      </p>
      <div style="margin: 20px 0; padding: 18px; background: #0e2242; border: 1px solid #2b4c80; border-radius: 10px; text-align: center;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">6-Digit Recovery Code</div>
        <div style="font-size: 32px; font-weight: 800; letter-spacing: 7px; color: #f5c518;">${safeCode}</div>
        <div style="font-size: 12px; color: #94a3b8; margin-top: 8px;">Expires in 15 minutes</div>
      </div>
      <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; margin: 0;">
        If you did not request a password reset, you can safely ignore this email—your account remains secure. Return to <a href="${escapeHtml(homeLink)}" style="color: #60a5fa;">ITEX League</a> to enter this code.
      </p>
    </div>
  `;

  const text = [
    `Hello ${payload.recipientName?.trim() || 'Fan'},`,
    '',
    'We received a request to reset your ITEX League Live Chat password.',
    `Your 6-digit recovery code is: ${payload.verificationCode}`,
    'This code expires in 15 minutes.',
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [payload.toEmail],
        subject: 'ITEX League Password Recovery Code',
        html,
        text,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Resend API password reset email failure:', res.status, errText);
      return {
        emailSent: false,
        requiresEmailProvider: false,
        provider: 'resend',
        message: `Email provider returned HTTP ${res.status}. Verify RESEND_API_KEY and EMAIL_FROM domain settings.`,
      };
    }

    return {
      emailSent: true,
      requiresEmailProvider: false,
      provider: 'resend',
      message: `6-digit recovery code sent to ${payload.toEmail}.`,
    };
  } catch (err) {
    console.error('Failed sending chat password reset email:', err);
    return {
      emailSent: false,
      requiresEmailProvider: false,
      provider: 'resend',
      message: 'Network request to email provider failed.',
    };
  }
}


