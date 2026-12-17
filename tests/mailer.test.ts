import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
} from '../src/lib/mail/templates';
import {
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
  sendTransactionalMail,
  type MailClientLike,
} from '../src/lib/mail/mailer';
import { maskEmail, maskPhone } from '../src/lib/security/pii-mask';

describe('Task 0.2 — Resend mailer, templates, PII masking & auth wiring', () => {
  it('masks customer emails and phone numbers safely for logs and audits', () => {
    assert.equal(maskEmail('rahul.sharma@lpu.in'), 'ra***@lpu.in');
    assert.equal(maskEmail('a@b.com'), 'a***@b.com');
    assert.equal(maskPhone('+919876543210'), '+91******3210');
    assert.equal(maskPhone('9876543210'), '******3210');
  });

  it('renders mobile-friendly password reset and email verification HTML with XSS escaping', () => {
    const reset = buildPasswordResetEmail({
      recipientName: 'Rahul <script>alert(1)</script>',
      resetUrl: 'https://ovenxpress.in/reset-password?token=tok123&x=1',
      expiresMinutes: 15,
    });

    assert.equal(reset.subject, 'Reset your Oven Xpress password');
    assert.equal(reset.html.includes('<script>'), false);
    assert.equal(reset.html.includes('&lt;script&gt;'), true);
    assert.equal(reset.html.includes('15 minutes'), true);
    assert.equal(reset.html.includes('https://ovenxpress.in/reset-password?token=tok123&amp;x=1'), true);
    assert.equal(reset.text.includes('https://ovenxpress.in/reset-password?token=tok123&x=1'), true);

    const verify = buildEmailVerificationEmail({
      recipientName: 'Ananya',
      verifyUrl: 'https://ovenxpress.in/verify-email?token=ver456',
      expiresHours: 24,
    });
    assert.equal(verify.subject, 'Verify your Oven Xpress email address');
    assert.equal(verify.html.includes('Verify Email Address'), true);
    assert.equal(verify.html.includes('24 hours'), true);
  });

  it('dispatches via mocked Resend client without logging secrets', async () => {
    const sentCalls: Array<{ from: string; to: string[]; subject: string }> = [];
    const logged: string[] = [];

    const mockClient: MailClientLike = {
      emails: {
        send: async (params) => {
          sentCalls.push({ from: params.from, to: params.to, subject: params.subject });
          return { data: { id: 'msg_12345' }, error: null };
        },
      },
    };

    const res = await sendPasswordResetEmail(
      {
        to: 'student@lpu.in',
        recipientName: 'Student',
        resetUrl: 'https://ovenxpress.in/reset-password?token=abc',
      },
      {
        client: mockClient,
        apiKey: 're_super_secret_key_never_log',
        fromAddress: 'Oven Xpress <noreply@ovenxpress.in>',
        nodeEnv: 'production',
        logger: {
          info: (...args) => logged.push(JSON.stringify(args)),
          warn: (...args) => logged.push(JSON.stringify(args)),
          error: (...args) => logged.push(JSON.stringify(args)),
        },
      }
    );

    assert.equal(res.ok, true);
    assert.equal(res.mode, 'resend');
    assert.equal(res.id, 'msg_12345');
    assert.equal(sentCalls.length, 1);
    assert.deepEqual(sentCalls[0], {
      from: 'Oven Xpress <noreply@ovenxpress.in>',
      to: ['student@lpu.in'],
      subject: 'Reset your Oven Xpress password',
    });
    assert.equal(logged.join('\n').includes('re_super_secret_key_never_log'), false);
  });

  it('uses dev console fallback only in non-production when API key is unset', async () => {
    const devLogs: string[] = [];
    const prodLogs: string[] = [];

    const devResult = await sendEmailVerificationEmail(
      {
        to: 'student@lpu.in',
        recipientName: 'Student',
        verifyUrl: 'http://localhost:3000/verify-email?token=devtok',
      },
      {
        apiKey: '',
        nodeEnv: 'development',
        logger: {
          info: (...args) => devLogs.push(JSON.stringify(args)),
          warn: (...args) => devLogs.push(JSON.stringify(args)),
        },
      }
    );

    assert.equal(devResult.ok, true);
    assert.equal(devResult.mode, 'dev-console');
    assert.equal(devLogs.length, 1);
    assert.equal(devLogs[0].includes('st***@lpu.in'), true);
    assert.equal(devLogs[0].includes('student@lpu.in'), false);

    const prodResult = await sendEmailVerificationEmail(
      {
        to: 'student@lpu.in',
        recipientName: 'Student',
        verifyUrl: 'https://ovenxpress.in/verify-email?token=prodtok',
      },
      {
        apiKey: '',
        nodeEnv: 'production',
        logger: {
          info: (...args) => prodLogs.push(JSON.stringify(args)),
          warn: (...args) => prodLogs.push(JSON.stringify(args)),
        },
      }
    );

    assert.equal(prodResult.ok, false);
    assert.equal(prodResult.mode, 'skipped');
    assert.equal(prodLogs.join('\n').includes('prodtok'), false);
  });

  it('fails safely without throwing when mocked Resend rejects or throws', async () => {
    const errorClient: MailClientLike = {
      emails: {
        send: async () => ({
          data: null,
          error: { message: 'Resend rate limit exceeded' },
        }),
      },
    };

    const rejectedRes = await sendTransactionalMail(
      {
        to: 'user@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test',
      },
      {
        client: errorClient,
        apiKey: 're_test_123',
        nodeEnv: 'production',
        logger: { error: () => {} },
      }
    );
    assert.equal(rejectedRes.ok, false);
    assert.equal(rejectedRes.mode, 'error');
    assert.equal(rejectedRes.error, 'Resend rate limit exceeded');

    const throwingClient: MailClientLike = {
      emails: {
        send: async () => {
          throw new Error('Network ECONNRESET');
        },
      },
    };

    const thrownRes = await sendTransactionalMail(
      {
        to: 'user@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test',
      },
      {
        client: throwingClient,
        apiKey: 're_test_123',
        nodeEnv: 'production',
        logger: { error: () => {} },
      }
    );
    assert.equal(thrownRes.ok, false);
    assert.equal(thrownRes.mode, 'error');
    assert.equal(thrownRes.error, 'Network ECONNRESET');
  });

  it('wires both password reset and email verification auth actions with rate limiting and masked logs', () => {
    const authActionsSource = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/auth/actions.ts'),
      'utf8'
    );

    assert.equal(authActionsSource.includes('sendPasswordResetEmail'), true);
    assert.equal(authActionsSource.includes('sendEmailVerificationEmail'), true);
    assert.equal(authActionsSource.includes('pwd-reset-ip:'), true);
    assert.equal(authActionsSource.includes('email-verify-ip:'), true);
    assert.equal(authActionsSource.includes('maskEmail('), true);
  });
});
