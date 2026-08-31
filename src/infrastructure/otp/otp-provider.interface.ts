export const OTP_PROVIDER = Symbol('OTP_PROVIDER');

export interface OtpSendResult {
  // Provider-generated record identifier, retained for auditability.
  verificationId: string;
  expiresAt?: Date;
}

// Twilio Verify checks the submitted code against the recipient phone number.
// The provider owns delivery and validation; callers never see the code.
export interface OtpProvider {
  send(phone: string): Promise<OtpSendResult>;
  verify(phone: string, code: string): Promise<boolean>;
}
