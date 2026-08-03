export const OTP_PROVIDER = Symbol('OTP_PROVIDER');

export interface OtpSendResult {
  // Opaque handle for this verification attempt. Meaningless outside the
  // provider that issued it — callers only ever pass it back to verify().
  verificationId: string;
  expiresAt?: Date;
}

// send()/verify() mirrors how every hosted "verify" vendor actually works
// (Twilio Verify, Vonage Verify, WorkOS MFA): the provider generates,
// delivers, and checks the code itself. Callers never see the code, so
// swapping StubOtpProvider for a real vendor later needs no change above
// this interface.
export interface OtpProvider {
  send(phone: string): Promise<OtpSendResult>;
  verify(verificationId: string, code: string): Promise<boolean>;
}
