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
