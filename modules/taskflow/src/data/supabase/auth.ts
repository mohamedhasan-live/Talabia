/* Sign-in belongs to Talabia: this reads who is signed in there, and everything else about accounts is done there. */
import type { AuthGateway, AuthSession, SignInResult, SignUpInput } from '../types';
import { AppError } from '@/domain/errors';
import { talabiaToken, tokenClaims } from './talabia-bridge';

const managed = () => AppError.validation('تُدار الحسابات من طلبية.');

export class SupabaseAuthGateway implements AuthGateway {
  async getSession(): Promise<AuthSession | null> {
    const t = await talabiaToken();
    if (!t) return null;
    const c = tokenClaims(t);
    return { userId: c.sub, email: c.email || '', expiresAt: new Date(c.exp * 1000).toISOString() };
  }
  async signIn(_e: string, _p: string): Promise<SignInResult> { throw managed(); }
  async signUp(_i: SignUpInput): Promise<SignInResult> { throw managed(); }
  async signOut(): Promise<void> { /* Talabia's sign-out covers it */ }
  async changePassword(): Promise<void> { throw managed(); }
  async requestPasswordReset(): Promise<void> { throw managed(); }
  async requestPasswordResetCode(): Promise<void> { throw managed(); }
  async verifyPasswordResetCode(): Promise<void> { throw managed(); }
  async completePasswordReset(): Promise<void> { throw managed(); }
  async requestEmailChange(): Promise<void> { throw managed(); }
  onAuthStateChange(): () => void { return () => undefined; }
}
