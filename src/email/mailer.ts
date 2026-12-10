import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import type { Order, SiteSettings } from '../types/marketplace.js';

export interface EmailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  adminEmail: string;
  notifyOnLogin: boolean;
  notifyOnAdmissionUpdate: boolean;
  notifyOnDocumentUpload: boolean;
}

export interface EmailLogEntry {
  id: string;
  timestamp: string;
  type: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  sentReal: boolean;
  statusMessage: string;
}

export interface EmailTemplate {
  id: string;
  title?: string;
  name?: string;
  category?: string;
  subject: string;
  body: string;
}

export function createMailer(rootDir: string) {
  const CONFIG_FILE = path.join(rootDir, 'email-config.json');
  const TEMPLATES_FILE = path.join(rootDir, 'email-templates.json');

  let emailConfig: EmailConfig = {
    host: process.env.EMAIL_SMTP_HOST || 'mail.privateemail.com',
    port: parseInt(process.env.EMAIL_SMTP_PORT || '465', 10),
    secure: process.env.EMAIL_SMTP_SECURE ? process.env.EMAIL_SMTP_SECURE === 'true' : true,
    user: process.env.EMAIL_SMTP_USER || 'info@studywithczechbridge.com',
    pass: process.env.EMAIL_SMTP_PASS || '',
    fromEmail: process.env.EMAIL_FROM || 'info@studywithczechbridge.com',
    fromName: process.env.EMAIL_FROM_NAME || 'Study With Czech Bridge',
    adminEmail: process.env.EMAIL_ADMIN_NOTIFY || 'info@studywithczechbridge.com',
    notifyOnLogin: true,
    notifyOnAdmissionUpdate: true,
    notifyOnDocumentUpload: true,
  };

  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) as Partial<EmailConfig>;
      emailConfig = { ...emailConfig, ...saved };
    } catch (err) {
      console.error('Could not parse email-config.json:', err);
    }
  }

  const emailLogs: EmailLogEntry[] = [];

  function saveEmailConfig() {
    try {
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(emailConfig, null, 2));
    } catch (err) {
      console.error('Could not save email-config.json:', err);
    }
  }

  function addEmailLog(log: Omit<EmailLogEntry, 'id' | 'timestamp'>): EmailLogEntry {
    const entry: EmailLogEntry = {
      id: 'log-' + Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toISOString(),
      ...log,
    };
    emailLogs.unshift(entry);
    if (emailLogs.length > 100) emailLogs.pop();
    return entry;
  }

  function getTransporter() {
    if (emailConfig.host && emailConfig.user && emailConfig.pass) {
      return nodemailer.createTransport({
        host: emailConfig.host,
        port: emailConfig.port,
        secure: emailConfig.secure,
        auth: {
          user: emailConfig.user,
          pass: emailConfig.pass,
        },
        tls: {
          rejectUnauthorized: false,
        },
      });
    }
    return null;
  }

  function stripHeaderNewlines(value: string): string {
    return String(value || '').replace(/[\r\n]+/g, ' ').trim();
  }

  async function sendEmail({
    to,
    replyTo,
    subject,
    text,
    html,
    type = 'general',
  }: {
    to: string;
    replyTo?: string;
    subject: string;
    text: string;
    html?: string;
    type?: string;
  }): Promise<EmailLogEntry> {
    const cleanFromName = stripHeaderNewlines(emailConfig.fromName || 'Study With Czech Bridge');
    const cleanFromEmail = stripHeaderNewlines(emailConfig.fromEmail || 'info@studywithczechbridge.com');
    const fromAddress = `"${cleanFromName}" <${cleanFromEmail}>`;
    const cleanTo = stripHeaderNewlines(to);
    const cleanReplyTo = replyTo ? stripHeaderNewlines(replyTo) : undefined;
    const cleanSubject = stripHeaderNewlines(subject);
    const transporter = getTransporter();

    let sentReal = false;
    let statusMessage = '';

    if (transporter) {
      try {
        const info = await transporter.sendMail({
          from: fromAddress,
          to: cleanTo,
          ...(cleanReplyTo ? { replyTo: cleanReplyTo } : {}),
          subject: cleanSubject,
          text,
          html: html || text,
        });
        sentReal = true;
        statusMessage = `Dispatched via SMTP (${info.messageId})`;
      } catch (err) {
        statusMessage = `SMTP Error: ${err instanceof Error ? err.message : String(err)} (Logged to activity history)`;
      }
    } else {
      statusMessage = 'Logged (Configure SMTP credentials to enable live inbox delivery)';
    }

    return addEmailLog({
      type,
      from: fromAddress,
      to: cleanTo,
      subject: cleanSubject,
      body: text,
      sentReal,
      statusMessage,
    });
  }

  function loadEmailTemplates(): EmailTemplate[] {
    if (fs.existsSync(TEMPLATES_FILE)) {
      try {
        return JSON.parse(fs.readFileSync(TEMPLATES_FILE, 'utf-8')) as EmailTemplate[];
      } catch (err) {
        console.error('Error reading email-templates.json:', err);
      }
    }
    return [];
  }

  function saveEmailTemplates(templates: EmailTemplate[]) {
    try {
      fs.writeFileSync(TEMPLATES_FILE, JSON.stringify(templates, null, 2));
    } catch (err) {
      console.error('Error writing email-templates.json:', err);
    }
  }

  async function sendOrderConfirmationEmails(order: Order, settings: SiteSettings, baseUrl: string) {
    const onboardingUrl = `${baseUrl}/order/status?ref=${encodeURIComponent(
      order.orderRef
    )}&token=${encodeURIComponent(order.onboardingToken)}`;

    const esc = (s: string) =>
      String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

    const customerHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <div style="background: #0e2344; color: #ffffff; padding: 20px; border-radius: 8px; text-align: center;">
          <h2 style="margin: 0; font-size: 1.25rem;">${esc(settings.companyName)} — Order Confirmed</h2>
          <p style="margin: 6px 0 0; font-size: 0.85rem; color: #cbd5e1;">Operated by ${esc(settings.legalOperator)}</p>
        </div>
        <div style="padding: 20px 0; color: #1e293b; font-size: 0.95rem; line-height: 1.6;">
          <p>Dear <strong>${esc(order.customerName)}</strong>,</p>
          <p>Thank you. Your payment has been verified via Stripe and your service order is ready for onboarding.</p>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin: 16px 0;">
            <div><strong>Order Reference:</strong> ${esc(order.orderRef)}</div>
            <div><strong>Service:</strong> ${esc(order.productName)}</div>
            <div><strong>Destination Country:</strong> ${esc(order.countryName)}</div>
            <div><strong>Paid Amount:</strong> EUR ${order.amountEur.toFixed(2)}</div>
            <div><strong>Payment Status:</strong> ${esc(order.paymentStatus)}</div>
          </div>
          <p>Next Step: Use your secure Order Onboarding portal below to upload your required academic documents and background notes:</p>
          <div style="text-align: center; margin: 22px 0;">
            <a href="${esc(onboardingUrl)}" style="background: #059669; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 8px; font-weight: 700; display: inline-block;">Open Onboarding &amp; Upload Documents</a>
          </div>
          <p style="font-size: 0.82rem; color: #64748b;">Need support? Contact ${esc(settings.supportEmail)} and quote reference ${esc(order.orderRef)}.</p>
        </div>
      </div>
    `;

    const customerEmailResult = await sendEmail({
      to: order.customerEmail,
      subject: `Order Confirmed (${order.orderRef}) — ${order.productName}`,
      text: `Dear ${order.customerName},\n\nYour payment for ${order.productName} (${order.countryName}) — EUR ${order.amountEur.toFixed(
        2
      )} has been verified.\n\nOrder Reference: ${order.orderRef}\nOpen Onboarding Portal: ${onboardingUrl}\n\nRegards,\n${settings.companyName} (${settings.legalOperator})`,
      html: customerHtml,
      type: 'order_confirmed_customer',
    });

    const adminEmailTarget = settings.supportEmail || emailConfig.adminEmail;
    let adminEmailResult: EmailLogEntry | null = null;
    if (adminEmailTarget) {
      adminEmailResult = await sendEmail({
        to: adminEmailTarget,
        subject: `New Verified Order: ${order.orderRef} — EUR ${order.amountEur.toFixed(2)}`,
        text: `Verified Stripe order received.\nRef: ${order.orderRef}\nCustomer: ${order.customerName} (${order.customerEmail})\nService: ${order.productName}\nCountry: ${order.countryName}\nAmount: EUR ${order.amountEur.toFixed(
          2
        )}\nStripe Session: ${order.stripeSessionId}`,
        type: 'order_confirmed_admin',
      });
    }

    return { customerEmailResult, adminEmailResult };
  }

  return {
    getConfig: () => emailConfig,
    getSafeConfig: () => ({ ...emailConfig, pass: emailConfig.pass ? '••••••••' : '' }),
    updateConfig: (updates: Partial<EmailConfig>) => {
      if (updates.host !== undefined) emailConfig.host = updates.host;
      if (updates.port !== undefined) emailConfig.port = Number(updates.port);
      if (updates.secure !== undefined) emailConfig.secure = Boolean(updates.secure);
      if (updates.user !== undefined) emailConfig.user = updates.user;
      if (updates.pass !== undefined && updates.pass !== '••••••••') emailConfig.pass = updates.pass;
      if (updates.fromEmail !== undefined) emailConfig.fromEmail = updates.fromEmail;
      if (updates.fromName !== undefined) emailConfig.fromName = updates.fromName;
      if (updates.adminEmail !== undefined) emailConfig.adminEmail = updates.adminEmail;
      if (updates.notifyOnLogin !== undefined) emailConfig.notifyOnLogin = Boolean(updates.notifyOnLogin);
      if (updates.notifyOnAdmissionUpdate !== undefined) {
        emailConfig.notifyOnAdmissionUpdate = Boolean(updates.notifyOnAdmissionUpdate);
      }
      if (updates.notifyOnDocumentUpload !== undefined) {
        emailConfig.notifyOnDocumentUpload = Boolean(updates.notifyOnDocumentUpload);
      }
      saveEmailConfig();
      return emailConfig;
    },
    getLogs: (limit = 20) => emailLogs.slice(0, limit),
    sendEmail,
    loadEmailTemplates,
    saveEmailTemplates,
    sendOrderConfirmationEmails,
  };
}
