declare module 'nodemailer' {
  export interface Transporter {
    sendMail(options: {
      from?: string;
      to: string;
      replyTo?: string;
      subject: string;
      text?: string;
      html?: string;
    }): Promise<{ messageId?: string }>;
  }

  export function createTransport(config: {
    host: string;
    port: number;
    secure: boolean;
    auth: { user: string; pass: string };
    tls?: { rejectUnauthorized?: boolean };
  }): Transporter;

  const nodemailer: {
    createTransport: typeof createTransport;
  };
  export default nodemailer;
}
