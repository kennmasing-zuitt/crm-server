// GraphQL documents shared by the auth tests.
export const SIGN_IN = `mutation ($email: String!, $password: String!) {
  signIn(input: { email: $email, password: $password }) { stage me { id roleKey } }
}`;
export const SET_NEW_PASSWORD = `mutation ($p: String!) { setNewPassword(newPassword: $p) { stage me { id } } }`;
export const BEGIN_ENROLMENT = `mutation { beginTotpEnrolment { qrDataUrl otpauthUrl secret } }`;
export const CONFIRM_ENROLMENT = `mutation ($code: String!) {
  confirmTotpEnrolment(code: $code) { stage me { id email roleKey roleLabel permissions } }
}`;
export const VERIFY_TOTP = `mutation ($code: String!) {
  verifyTotp(code: $code) { stage me { id email roleKey permissions } }
}`;
export const CHANGE_PASSWORD = `mutation ($current: String!, $next: String!) {
  changePassword(input: { currentPassword: $current, newPassword: $next })
}`;
export const SIGN_OUT = `mutation { signOut }`;
export const SIGN_OUT_EVERYWHERE = `mutation { signOutEverywhere }`;
export const ME = `{ me { id email roleKey roleLabel permissions } }`;
export const AUTH_STATE = `{ authState { stage me { id } } }`;

export interface StageData {
  stage: string | null;
  me: { id: string; email?: string; roleKey?: string; permissions?: string[] } | null;
}
