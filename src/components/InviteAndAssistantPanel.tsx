import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bot,
  Check,
  Contact,
  Copy,
  Gift,
  Send,
  Share2,
  UserPlus,
} from 'lucide-react';
import { apiFetch, UserProfile, UserStats } from '../lib/api';
import { SafeImage } from './NLogo';

export function InviteFriendsView({
  currentUser,
  stats,
  onOpenProfile,
  onToast,
}: {
  currentUser: UserProfile;
  stats: UserStats;
  onOpenProfile: (username: string) => void;
  onToast: (msg: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [contactsInput, setContactsInput] = useState('');
  const [matches, setMatches] = useState<
    Array<{ uid: string; username: string; displayName: string; avatarUrl: string; bio: string }>
  >([]);
  const [searching, setSearching] = useState(false);

  const inviteLink = `${window.location.origin}/?ref=${encodeURIComponent(
    currentUser.referralCode
  )}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `Join me on N — Connect. Create. Share. Use my invite link for +50 reward points: ${inviteLink}`
  )}`;

  const copyInvite = async () => {
    await navigator.clipboard?.writeText(inviteLink).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    onToast('Invitation link copied.');
  };

  const handleFindContacts = async (entries: string[]) => {
    setSearching(true);
    try {
      const res = await apiFetch<{ matches: typeof matches }>('/api/users/contacts/match', {
        method: 'POST',
        body: JSON.stringify({ contacts: entries }),
      });
      setMatches(res.matches || []);
      onToast(
        res.matches?.length
          ? `Found ${res.matches.length} contact(s) already on N.`
          : 'No contacts matched yet. Send them your invite link.'
      );
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Contact lookup failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleDeviceContactPicker = async () => {
    const nav = navigator as Navigator & {
      contacts?: {
        select: (
          props: string[],
          opts: { multiple: boolean }
        ) => Promise<Array<{ email?: string[]; tel?: string[] }>>;
      };
    };
    if (!nav.contacts?.select) {
      onToast(
        'Native contact picker is supported on mobile browsers. Paste phone numbers or emails below instead.'
      );
      return;
    }
    try {
      const picked = await nav.contacts.select(['email', 'tel'], { multiple: true });
      const flat = picked.flatMap((c) => [...(c.email || []), ...(c.tel || [])]);
      await handleFindContacts(flat);
    } catch {
      onToast('Contact permission cancelled.');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-24 lg:pb-12">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
          Invite Friends & Rewards
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Earn 100 N Points for every friend who joins through your referral link or QR code.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        {/* Referral Stats & Links */}
        <div className="md:col-span-7 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-6 space-y-5">
          <div className="grid grid-cols-2 gap-4 pb-5 border-b border-slate-200 dark:border-white/10">
            <div>
              <div className="text-xs text-slate-500">Successful Referrals</div>
              <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                {stats.referralsCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Reward Points</div>
              <div className="font-mono text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400 mt-1 inline-flex items-center gap-1.5">
                <Gift className="w-5 h-5" />
                {currentUser.rewardPoints}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500">Your Referral Code</label>
            <div className="h-11 px-4 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 flex items-center justify-between">
              <span className="font-mono text-base font-semibold tracking-wider">
                {currentUser.referralCode}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(currentUser.referralCode).catch(() => {});
                  onToast('Referral code copied.');
                }}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Copy code
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500">Direct Invitation Link</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={inviteLink}
                className="flex-1 h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-600 dark:text-slate-300"
              />
              <button
                type="button"
                onClick={copyInvite}
                className="h-11 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              Share via WhatsApp
            </a>
            <button
              type="button"
              onClick={handleDeviceContactPicker}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium inline-flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap"
            >
              <Contact className="w-4 h-4" />
              Pick Phone Contacts
            </button>
          </div>
        </div>

        {/* QR Invitation Card */}
        <div className="md:col-span-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-6 flex flex-col items-center justify-center text-center space-y-4">
          <div className="p-4 rounded-2xl bg-white border border-slate-200">
            <QRCodeSVG value={inviteLink} size={172} />
          </div>
          <div>
            <div className="font-display font-semibold text-base">Scan to Join N</div>
            <p className="text-xs text-slate-500 mt-1">
              Friends scan this QR code to register with your referral automatically applied.
            </p>
          </div>
        </div>
      </div>

      {/* Contact Match Finder */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold">
            Find Friends from Contacts
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Enter phone numbers or email addresses (comma or newline separated) with your
            permission to check who is already on N.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={contactsInput}
            onChange={(e) => setContactsInput(e.target.value)}
            placeholder="kenji@n-platform.app, +14155550199"
            className="flex-1 h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm"
          />
          <button
            type="button"
            disabled={searching || !contactsInput.trim()}
            onClick={() =>
              handleFindContacts(
                contactsInput
                  .split(/[\n,;]+/)
                  .map((s) => s.trim())
                  .filter(Boolean)
              )
            }
            className="h-11 px-5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium whitespace-nowrap disabled:opacity-50"
          >
            {searching ? 'Checking...' : 'Find Friends'}
          </button>
        </div>

        {matches.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-white/6 border-t border-slate-200 dark:border-white/10 pt-2">
            {matches.map((m) => (
              <div key={m.uid} className="py-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenProfile(m.username)}
                  className="flex items-center gap-3 text-left"
                >
                  <SafeImage
                    src={m.avatarUrl}
                    alt={m.displayName}
                    className="w-10 h-10 rounded-xl object-cover"
                  />
                  <div>
                    <div className="text-sm font-medium">{m.displayName}</div>
                    <div className="text-xs text-slate-500">@{m.username}</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfile(m.username)}
                  className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  View Profile
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AiAssistantView({
  onToast,
}: {
  onToast: (msg: string) => void;
}) {
  const [turns, setTurns] = useState<Array<{ role: 'user' | 'model'; text: string }>>([
    {
      role: 'model',
      text: 'Hello. I am N Studio Assistant. Ask me to craft captions, brainstorm vertical reel scripts, translate messages, or draft thoughtful replies.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || busy) return;
    const nextHistory = [...turns, { role: 'user' as const, text: clean }];
    setTurns(nextHistory);
    setInput('');
    setBusy(true);
    try {
      const res = await apiFetch<{ reply: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ message: clean, history: turns }),
      });
      setTurns([...nextHistory, { role: 'model', text: res.reply }]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Assistant error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto h-[calc(100vh-140px)] lg:h-[calc(100vh-64px)] rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] flex flex-col overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-base font-semibold">N Studio Assistant</h1>
            <p className="text-xs text-slate-500">
              Creative captions, hashtag strategy, translation, and chat drafting
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {turns.map((turn, idx) => (
          <div
            key={idx}
            className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                turn.role === 'user'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-[#171D2B] text-slate-900 dark:text-slate-100'
              }`}
            >
              {turn.text}
            </div>
          </div>
        ))}
        {busy && (
          <div className="text-xs text-slate-500 px-2">Generating response...</div>
        )}
      </div>

      <div className="px-4 py-2 border-t border-slate-100 dark:border-white/6 flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          'Write 3 minimalist captions for a rainy city street photo',
          'Suggest a 15-second vertical reel concept',
          'Translate "See you at the studio at 7" into Japanese and Spanish',
        ].map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => sendPrompt(q)}
            className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-blue-600/10 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendPrompt(input);
        }}
        className="p-4 border-t border-slate-200 dark:border-white/10 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask N Studio Assistant anything..."
          className="flex-1 h-11 px-4 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="h-11 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
