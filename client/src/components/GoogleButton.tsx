import { useEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { useAuth } from '../lib/auth';

declare global { interface Window { google?: any } }

let gsi: Promise<void> | null = null;
/** Google Identity Services script, loaded once. */
const loadGsi = () => (gsi ??= new Promise<void>((ok, bad) => {
  if (window.google?.accounts?.id) return ok();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.onload = () => ok();
  s.onerror = () => { gsi = null; bad(new Error('Google sign-in could not be loaded')); };
  document.head.appendChild(s);
}));

/** "Continue with Google" — only shown when the Super Admin has turned Google sign-in on. */
export function GoogleButton({ onDone, onError, first }: { onDone: () => void; onError: (e: unknown) => void; first?: boolean }) {
  const { loginWithGoogle } = useAuth();
  const [cfg, setCfg] = useState<{ enabled: boolean; clientId: string | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { get('/auth/google-config').then(setCfg).catch(() => setCfg({ enabled: false, clientId: null })); }, []);
  useEffect(() => {
    if (!cfg?.enabled || !cfg.clientId) return;
    let dead = false;
    loadGsi().then(() => {
      if (dead || !box.current) return;
      window.google.accounts.id.initialize({
        client_id: cfg.clientId,
        callback: async (r: { credential: string }) => { try { await loginWithGoogle(r.credential); onDone(); } catch (e) { onError(e); } },
      });
      window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', width: Math.min(400, box.current.clientWidth || 340) });
    }).catch(onError);
    return () => { dead = true; };
  }, [cfg]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cfg?.enabled) return null;
  const or = <div className="row" style={{ alignItems: 'center', gap: 10, margin: first ? '12px 0 4px' : '0 0 12px' }}><hr style={{ flex: 1, margin: 0 }} /><span className="small-text muted">or {first ? 'fill in the form' : ''}</span><hr style={{ flex: 1, margin: 0 }} /></div>;
  return (
    <div style={{ margin: first ? '0 0 6px' : '14px 0 4px' }}>
      {!first && or}
      {/* the real Google button (an iframe that cannot be styled) sits invisible on top of our own gradient button, so a click still goes to Google */}
      <div className="g-wrap">
        <div className="g-fake" aria-hidden="true">
          <span className="g-logo"><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" /><path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.2C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.2z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z" /></svg></span>
          <span>Continue with Google</span>
        </div>
        <div ref={box} className="g-real" />
      </div>
      {first && or}
    </div>
  );
}
