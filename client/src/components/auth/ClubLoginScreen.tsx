import React, { useEffect, useState } from 'react';
import { ShieldCheck, Lock, User, Eye, EyeOff, AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { loginToClubWorkspace, type SessionInfo } from '../../api/cloud';

interface ClubLoginScreenProps {
  onAuthenticated: (session: SessionInfo) => void;
}

export const ClubLoginScreen: React.FC<ClubLoginScreenProps> = ({ onAuthenticated }) => {
  const [memberName, setMemberName] = useState(() => {
    try {
      return localStorage.getItem('rac_last_member_name') || '';
    } catch {
      return '';
    }
  });
  const [passcode, setPasscode] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const id = window.setInterval(() => {
      setLockoutSeconds((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockoutSeconds]);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || lockoutSeconds > 0) return;

    const cleanName = memberName.trim();
    if (cleanName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!passcode.trim()) {
      setError('Please enter the Club Access Code.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await loginToClubWorkspace(cleanName, passcode, honeypot);
      if (!result.ok) {
        setError(result.error);
        setPasscode('');
        setShakeKey((k) => k + 1);
        if (result.retryAfterSeconds && result.retryAfterSeconds > 0) {
          setLockoutSeconds(result.retryAfterSeconds);
        }
        return;
      }
      try {
        localStorage.setItem('rac_last_member_name', cleanName);
      } catch {
        // ignore storage restrictions
      }
      setUnlocked(true);
      window.setTimeout(() => {
        onAuthenticated(result.session);
      }, 420);
    } catch {
      setError('Network error while connecting to workspace. Please try again.');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
      <div
        key={shakeKey > 0 ? `shake-${shakeKey}` : 'card'}
        className={`login-card${shakeKey > 0 ? ' anim-shake' : ''}${unlocked ? ' login-unlocked' : ''}`}
      >
        <div className="login-brand">
          <div className={`login-shield${unlocked ? ' unlocked' : ''}`}>
            {unlocked ? <CheckCircle2 size={24} /> : <ShieldCheck size={22} />}
          </div>
          <div>
            <h1 className="login-title">Rotaract Report Studio</h1>
            <p className="login-subtitle">Shared Club Workspace · Cloud Synced</p>
          </div>
        </div>

        <p className="login-desc">
          Sign in with your name and the Club Access Code to access shared project reports, club directory, and templates across devices.
        </p>

        {error && (
          <div className="login-error" role="alert">
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <div>{error}</div>
              {lockoutSeconds > 0 && (
                <div style={{ fontSize: 11.5, marginTop: 3, opacity: 0.9 }}>
                  Try again in <strong>{formatCountdown(lockoutSeconds)}</strong>.
                </div>
              )}
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate>
          {/* Bot honeypot — invisible to real users & screen readers */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '-9999px',
              width: 1,
              height: 1,
              overflow: 'hidden',
            }}
          >
            <label htmlFor="rac-website-hp">Website</label>
            <input
              id="rac-website-hp"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="rac-member-name">
              <User size={13} /> Your Name
            </label>
            <input
              id="rac-member-name"
              className="input"
              type="text"
              autoComplete="name"
              placeholder="e.g., Rehan Perera"
              maxLength={60}
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              disabled={submitting || lockoutSeconds > 0}
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="rac-passcode">
              <Lock size={13} /> Club Access Code
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="rac-passcode"
                className="input"
                type={showPasscode ? 'text' : 'password'}
                autoComplete="current-password"
                spellCheck={false}
                placeholder="Enter club access code"
                maxLength={128}
                style={{ paddingRight: 38 }}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                disabled={submitting || lockoutSeconds > 0}
              />
              <button
                type="button"
                className="login-eye-btn"
                onClick={() => setShowPasscode((v) => !v)}
                aria-label={showPasscode ? 'Hide access code' : 'Show access code'}
                tabIndex={-1}
              >
                {showPasscode ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary login-submit-btn"
            disabled={submitting || unlocked || lockoutSeconds > 0}
          >
            {unlocked
              ? 'Unlocked! Entering Workspace...'
              : submitting
                ? 'Verifying securely...'
                : lockoutSeconds > 0
                  ? `Locked (${formatCountdown(lockoutSeconds)})`
                  : 'Enter Club Workspace'}
            {!submitting && !unlocked && lockoutSeconds === 0 && <ArrowRight size={15} />}
          </button>
        </form>

        <div className="login-security-note">
          <Lock size={12} style={{ flexShrink: 0 }} />
          <span>
            Secured with scrypt verification, HttpOnly SameSite=Strict sessions, CSRF origin enforcement, and persistent brute-force lockout.
          </span>
        </div>
      </div>
    </div>
  );
};
