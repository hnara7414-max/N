import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowRight,
  KeyRound,
  Mail,
  Phone,
  ShieldCheck,
  Sun,
  Moon,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, UserProfile } from '../lib/api';
import { NLogo, SafeImage } from './NLogo';

type AuthMode = 'phone' | 'login' | 'register' | 'recovery';

interface AuthOnboardingProps {
  initialReferralCode?: string;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: UserProfile, isFirebase?: boolean) => void;
}

export function AuthOnboarding({
  initialReferralCode = '',
  darkMode,
  onToggleTheme,
  onAuthenticated,
}: AuthOnboardingProps) {
  const [mode, setMode] = useState<AuthMode>('phone');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Phone OTP state
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState('');
  const [phoneDisplayName, setPhoneDisplayName] = useState('');
  const [phoneUsername, setPhoneUsername] = useState('');

  // Email/Password state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [requires2FA, setRequires2FA] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  // Recovery state
  const [recoverySent, setRecoverySent] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const resp = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Google sign-in failed');
      onAuthenticated(idToken, data.user, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        sent: boolean;
        delivery: string;
        previewCode?: string;
      }>('/api/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ phone, purpose: 'phone_auth' }),
      });
      setOtpSent(true);
      if (res.previewCode) {
        setPreviewOtp(res.previewCode);
        setNotice(
          'SMS provider keys are optional in preview — use the generated verification code shown below, or add Twilio secrets in Settings for live SMS.'
        );
      } else {
        setNotice('Verification code sent via SMS.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>(
        '/api/auth/otp/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            phone,
            code: otpCode,
            displayName: phoneDisplayName,
            username: phoneUsername,
            referralCode,
          }),
        }
      );
      onAuthenticated(res.token, res.user, false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        token?: string;
        user?: UserProfile;
        requiresTwoFactor?: boolean;
        previewCode?: string;
        message?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: email,
          password,
          otpCode: requires2FA ? twoFactorCode : undefined,
        }),
      });
      if (res.requiresTwoFactor) {
        setRequires2FA(true);
        if (res.previewCode) setPreviewOtp(res.previewCode);
        setNotice(res.message || 'Enter your 6-digit two-factor code.');
        return;
      }
      if (res.token && res.user) {
        onAuthenticated(res.token, res.user, false);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            displayName,
            username,
            referralCode,
          }),
        }
      );
      onAuthenticated(res.token, res.user, false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await apiFetch<{ previewCode?: string }>('/api/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ email, purpose: 'password_reset' }),
      });
      setRecoverySent(true);
      if (res.previewCode) setPreviewOtp(res.previewCode);
      setNotice('Recovery code generated. Enter it below with your new password.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not start recovery.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email, code: recoveryCode, newPassword }),
      });
      setNotice('Password updated. Sign in with your new credentials.');
      setMode('login');
      setRecoverySent(false);
      setPreviewOtp('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Recovery failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#090B10] text-slate-900 dark:text-slate-100 grid lg:grid-cols-12">
      {/* Editorial Brand Showcase Column */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-10 xl:p-14 overflow-hidden bg-slate-950 text-white">
        <SafeImage
          src="/src/assets/images/n_onboarding_hero_1796539105978.jpg"
          alt="N glass prism sculpture"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/55 to-[#090B10]/30" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <NLogo size={38} />
            <span className="font-display text-2xl font-bold tracking-tight">N</span>
          </div>
          <span className="text-xs font-medium text-slate-300 tracking-wide">
            Connect · Create · Share
          </span>
        </div>

        <div className="relative z-10 max-w-xl space-y-6">
          <h1 className="font-display text-4xl xl:text-5xl font-bold leading-[1.08] tracking-tight text-white">
            One quiet space for private conversations, visual stories, and live studio calls.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-lg">
            N brings end-to-end encrypted messaging, high-contrast visual feeds, 24-hour stories,
            vertical reels, WebRTC calls, and Gemini creative tools into a single unified network.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-4 border-t border-white/15 text-sm">
            <div>
              <div className="font-display font-semibold text-white">Private Chat</div>
              <div className="text-xs text-slate-400 mt-1">
                AES-GCM E2EE, voice notes, groups & communities
              </div>
            </div>
            <div>
              <div className="font-display font-semibold text-white">Visual Feed</div>
              <div className="text-xs text-slate-400 mt-1">
                Multi-photo posts, 24h stories & short vertical reels
              </div>
            </div>
            <div>
              <div className="font-display font-semibold text-white">Studio & Calls</div>
              <div className="text-xs text-slate-400 mt-1">
                WebRTC voice/video calling & AI photo grading
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Authentication Form Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 xl:p-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 lg:hidden">
            <NLogo size={34} showWordmark />
          </div>
          <div className="hidden lg:block text-sm font-medium text-slate-500 dark:text-slate-400">
            Member Access
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
            aria-label="Toggle color theme"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-8 space-y-6">
          <div className="space-y-1.5">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              {mode === 'phone' && 'Continue with phone'}
              {mode === 'login' && 'Welcome back'}
              {mode === 'register' && 'Create your N handle'}
              {mode === 'recovery' && 'Recover account'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Connect. Create. Share. Sign in securely to sync your feed and messages.
            </p>
          </div>

          {/* Primary Google Sign-In */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full h-12 px-4 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#131824] hover:bg-slate-50 dark:hover:bg-[#192030] text-slate-900 dark:text-white font-medium text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
            <span>or choose method</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
          </div>

          {/* Auth Method Segmented Switch */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => {
                setMode('phone');
                setError('');
                setNotice('');
              }}
              className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'phone'
                  ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              Phone OTP
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setNotice('');
              }}
              className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Sign Up
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-sm text-blue-800 dark:text-blue-200 space-y-1.5">
              <div>{notice}</div>
              {previewOtp && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Verification code:
                  </span>
                  <span className="font-mono text-base font-semibold tracking-widest text-blue-700 dark:text-blue-300">
                    {previewOtp}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* PHONE OTP FLOW */}
          {mode === 'phone' && (
            <form
              onSubmit={otpSent ? handleVerifyPhoneOtp : handleSendPhoneOtp}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Phone Number (with country code)
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 415 555 0199"
                  disabled={otpSent}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {otpSent && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      6-Digit OTP Code
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 font-mono text-base tracking-[0.25em] focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Display Name (new users)
                      </label>
                      <input
                        type="text"
                        value={phoneDisplayName}
                        onChange={(e) => setPhoneDisplayName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Username (optional)
                      </label>
                      <input
                        type="text"
                        value={phoneUsername}
                        onChange={(e) => setPhoneUsername(e.target.value)}
                        placeholder="alex.r"
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Referral Code (optional)
                    </label>
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="NSTUDIO1"
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <span>{otpSent ? 'Verify & Continue' : 'Send OTP Code'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {otpSent && (
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode('');
                    setPreviewOtp('');
                    setNotice('');
                  }}
                  className="w-full text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  Change phone number
                </button>
              )}
            </form>
          )}

          {/* EMAIL LOGIN FLOW */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Email or Username
                </label>
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('recovery');
                      setError('');
                      setNotice('');
                    }}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {requires2FA && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Two-Factor Authentication Code
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="6-digit code"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 font-mono text-base tracking-[0.25em] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <span>{requires2FA ? 'Verify 2FA & Sign In' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* EMAIL REGISTER FLOW */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Maya Lin"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Unique Username
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    placeholder="maya.lin"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="maya@studio.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Password (min 6 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Referral Code (optional · earns +50 points)
                </label>
                <input
                  type="text"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="Enter invite code"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <span>Create N Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* ACCOUNT RECOVERY FLOW */}
          {mode === 'recovery' && (
            <form
              onSubmit={recoverySent ? handleCompleteRecovery : handleRequestRecovery}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Account Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              {recoverySent && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      6-Digit Recovery Code
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, ''))}
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 font-mono tracking-[0.25em] focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <span>{recoverySent ? 'Reset Password' : 'Send Recovery Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                Back to Sign In
              </button>
            </form>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span>Protected sessions · End-to-end encrypted messaging</span>
        </div>
      </div>
    </div>
  );
}
