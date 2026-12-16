import { useEffect, useRef, useState } from 'react';
import { BookLock, MessageCircle, PiggyBank, ShieldCheck, UserRoundPlus } from 'lucide-react';
import { DEMO, SUPABASE_CONFIGURED, useApp } from '../context';

type JoinDetails = { society_name: string; username: string; full_name: string; email: string; phone_e164: string };
const PENDING_JOIN_KEY = 'stokvelhub.pendingJoin';

export default function Login() {
  const { api, session, loading, reloadSession, toast, tick, passwordRecovery, clearPasswordRecovery } = useApp();
  const [mode, setMode] = useState<'signin' | 'join'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accountSetup, setAccountSetup] = useState(false);
  const [accountUsername, setAccountUsername] = useState('');
  const [join, setJoin] = useState<JoinDetails>({ society_name: '', username: '', full_name: '', email: '', phone_e164: '+27' });
  const [sent, setSent] = useState<'join' | 'account' | 'reset' | null>(null);
  const [busy, setBusy] = useState(false);
  const joining = useRef(false);

  useEffect(() => {
    if (DEMO || !SUPABASE_CONFIGURED || loading || joining.current) return;
    const saved = localStorage.getItem(PENDING_JOIN_KEY);
    if (!saved) return;
    joining.current = true;
    setBusy(true);
    try {
      const details = JSON.parse(saved) as JoinDetails;
      void api.joinSociety(details).then(async () => {
        localStorage.removeItem(PENDING_JOIN_KEY);
        await reloadSession();
        toast('Your membership is ready. Welcome to the stokvel.');
      }).catch((err: unknown) => {
        joining.current = false;
        setBusy(false);
        toast((err as Error).message, 'err');
      });
    } catch {
      localStorage.removeItem(PENDING_JOIN_KEY);
      joining.current = false;
      setBusy(false);
      toast('Your saved join details could not be read. Please submit the form again.', 'err');
    }
  }, [api, loading, reloadSession, toast, tick]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if ((mode === 'join' || accountSetup || passwordRecovery) && password !== confirmPassword) {
      toast('The passwords do not match.', 'err');
      return;
    }
    setBusy(true);
    try {
      if (passwordRecovery) {
        const accountEmail = session?.member.email ?? '';
        await api.updateAccount(password, accountUsername);
        await api.signOut();
        await reloadSession();
        clearPasswordRecovery();
        setMode('signin');
        setSent(null);
        setEmail(accountEmail);
        setPassword('');
        setConfirmPassword('');
        toast('Your password and username have been updated. Sign in with your new password.');
      } else if (mode === 'join') {
        const details = { ...join, username: join.username.trim().toLowerCase(), email: join.email.trim().toLowerCase() };
        if (DEMO) {
          await api.joinSociety(details);
          await api.signIn(details.email, password);
          await reloadSession();
        } else {
          localStorage.setItem(PENDING_JOIN_KEY, JSON.stringify(details));
          await api.signUp(details.email, password, details.username);
          setSent('join');
        }
      } else if (accountSetup) {
        await api.signUp(email.trim().toLowerCase(), password, accountUsername.trim().toLowerCase());
        setSent('account');
      } else {
        await api.signIn(email.trim(), password);
        await reloadSession();
      }
    } catch (err) {
      if (mode === 'join' && !DEMO) localStorage.removeItem(PENDING_JOIN_KEY);
      toast((err as Error).message, 'err');
    }
    setBusy(false);
  }

  async function sendPasswordReset() {
    if (!email.trim()) {
      toast('Enter your email address first.', 'err');
      return;
    }
    setBusy(true);
    try {
      clearPasswordRecovery();
      setSent(null);
      await api.sendPasswordReset(email.trim().toLowerCase());
      setSent('reset');
    } catch (err) {
      toast((err as Error).message, 'err');
    }
    setBusy(false);
  }

  async function cancelPasswordRecovery() {
    setBusy(true);
    try {
      await api.signOut();
      clearPasswordRecovery();
      setPassword('');
      setConfirmPassword('');
      await reloadSession();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
    setBusy(false);
  }

  const feat = (icon: JSX.Element, title: string, text: string) => (
    <div className="feat"><div className="icon-circle">{icon}</div><div><b style={{ color: '#fff' }}>{title}</b><div className="small" style={{ marginTop: 2 }}>{text}</div></div></div>
  );
  return (
    <div className="login">
      <div className="art">
        <div className="brand"><div className="logo"><PiggyBank size={20} /></div><div><b>StokvelHub</b><span>Savings club management</span></div></div>
        <div>
          <h1>Every rand, <em>visible to every member.</em></h1>
          {feat(<BookLock size={17} />, 'Shared, tamper-evident ledger', 'Each entry carries a fingerprint of the one before it. Change one, and the chain breaks for everyone to see.')}
          {feat(<ShieldCheck size={17} />, 'Two people for every rand', 'Nobody confirms their own payment or pays out a loan they approved.')}
          {feat(<MessageCircle size={17} />, 'WhatsApp updates', 'Payment confirmations, loan payouts and monthly ledger checks straight to your phone.')}
        </div>
        <div className="small" style={{ color: '#9fb8aa' }}>Your personal information is processed in line with POPIA.</div>
      </div>
      <div className="pane">
        {!DEMO && !SUPABASE_CONFIGURED ? (
          <div className="box form">
            <h2>Connect Supabase</h2>
            <p className="muted" style={{ margin: 0 }}>This app is configured for real member sign-in, not demo data. Add your Supabase project credentials to enable sign-in and role-based access.</p>
            <ol className="small setup-steps">
              <li>Create or open your Supabase project.</li>
              <li>In <b>Project Settings → API</b>, copy the Project URL and the public anon/publishable key.</li>
              <li>Add them to the project’s <code>.env.local</code> file:</li>
            </ol>
            <pre className="setup-code">{'VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co\nVITE_SUPABASE_ANON_KEY=YOUR-PUBLIC-ANON-KEY\nVITE_DEMO=false'}</pre>
            <p className="small muted" style={{ margin: 0 }}>Then restart <code>npm run dev</code>. Never put a Supabase service-role key in frontend code.</p>
            <p className="small muted" style={{ margin: 0 }}>Run the database migrations and create your first official member in Supabase before signing in.</p>
          </div>
        ) : <form className="box form" onSubmit={submit}>
          {!passwordRecovery && <div className="tabs" aria-label="Account options">
            <button type="button" className={mode === 'signin' ? 'on' : ''} onClick={() => { setMode('signin'); setSent(null); setAccountSetup(false); }}>Sign in</button>
            <button type="button" className={mode === 'join' ? 'on' : ''} onClick={() => { setMode('join'); setSent(null); setAccountSetup(false); }}>Join a stokvel</button>
          </div>}
          <h2>{passwordRecovery ? 'Set your password' : sent === 'reset' ? 'Check your email' : sent === 'account' ? 'Confirm your account' : sent === 'join' ? 'Confirm your email' : accountSetup ? 'Create your account' : mode === 'join' ? 'Become a member' : 'Sign in'}</h2>
          {sent ? (
            <p>{sent === 'reset'
              ? <>If an account exists for <b>{email}</b>, we sent a password reset link. Open it in this browser to choose your username and password.</>
              : <>We sent a confirmation email to <b>{sent === 'join' ? join.email : email}</b>. Open it in this browser to verify your address, then sign in here with your email and password.</>}</p>
          ) : passwordRecovery ? (
            <>
              <p className="muted" style={{ margin: 0 }}>Choose a username for your profile and a new password.</p>
              <div className="field"><label>Username</label><input required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]{3,30}" title="Use 3–30 letters, numbers, or underscores" autoComplete="username" autoCapitalize="none" spellCheck={false} value={accountUsername} onChange={e => setAccountUsername(e.target.value.toLowerCase())} /></div>
              <div className="field"><label>New password</label><input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></div>
              <div className="field"><label>Confirm password</label><input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></div>
              <button className="btn primary" disabled={busy}>{busy ? 'Updating…' : 'Save password and username'}</button>
              <button type="button" className="btn" disabled={busy} onClick={cancelPasswordRecovery}>Cancel</button>
            </>
          ) : mode === 'join' ? (
            <>
              <p className="muted" style={{ margin: 0 }}>Create your username and password, then confirm your email address to complete your membership.</p>
              <div className="field"><label>Stokvel name</label><input required value={join.society_name} onChange={e => setJoin({ ...join, society_name: e.target.value })} placeholder={DEMO ? 'Thusanang Stokvel' : 'Enter the exact stokvel name'} /></div>
              <div className="field"><label>Username</label><input required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]{3,30}" title="Use 3–30 letters, numbers, or underscores" autoComplete="username" autoCapitalize="none" spellCheck={false} value={join.username} onChange={e => setJoin({ ...join, username: e.target.value.toLowerCase() })} placeholder="e.g. denzel_01" /></div>
              <div className="field"><label>Full name and surname</label><input required autoComplete="name" value={join.full_name} onChange={e => setJoin({ ...join, full_name: e.target.value })} placeholder="Your full name" /></div>
              <div className="field"><label>E-mail address</label><input type="email" required autoComplete="email" value={join.email} onChange={e => setJoin({ ...join, email: e.target.value })} placeholder="you@example.co.za" /></div>
              <div className="field"><label>WhatsApp number</label><input type="tel" required pattern="\+27\d{9}" title="Use +27 followed by 9 digits" value={join.phone_e164} onChange={e => setJoin({ ...join, phone_e164: e.target.value })} placeholder="+27821234567" /></div>
              <div className="field"><label>Password</label><input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></div>
              <div className="field"><label>Confirm password</label><input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></div>
              <label className="check"><input type="checkbox" required /> <span>I confirm these details are correct and agree to the stokvel’s membership rules.</span></label>
              <button className="btn primary" disabled={busy}><UserRoundPlus size={16} />{busy ? 'Preparing…' : DEMO ? 'Join demo stokvel' : 'Create account'}</button>
            </>
          ) : accountSetup ? (
            <>
              <p className="muted" style={{ margin: 0 }}>If your stokvel has already registered you, create your account with that same email. If you have already used an email sign-in link, use “Forgot password?” instead.</p>
              <div className="field"><label>Username</label><input required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]{3,30}" title="Use 3–30 letters, numbers, or underscores" autoComplete="username" autoCapitalize="none" spellCheck={false} value={accountUsername} onChange={e => setAccountUsername(e.target.value.toLowerCase())} /></div>
              <div className="field"><label>E-mail address</label><input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.co.za" /></div>
              <div className="field"><label>Password</label><input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></div>
              <div className="field"><label>Confirm password</label><input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></div>
              <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
              <button type="button" className="btn" onClick={() => setAccountSetup(false)}>Back to sign in</button>
            </>
          ) : (
            <>
              <p className="muted" style={{ margin: 0 }}>{DEMO ? 'Demo mode: any e-mail works. You will start as an ordinary member.' : 'Sign in using the email address and password you registered with. Use “Forgot password?” if you previously signed in by email link.'}</p>
              <div className="field"><label>E-mail address</label><input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.co.za" /></div>
              <div className="field"><label>Password</label><input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></div>
              <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : DEMO ? 'Enter demo' : 'Sign in'}</button>
              {!DEMO && <div className="btns">
                <button type="button" className="btn" onClick={() => { setAccountSetup(true); setSent(null); }}>Create account</button>
                <button type="button" className="btn" disabled={busy} onClick={sendPasswordReset}>Forgot password?</button>
              </div>}
            </>
          )}
        </form>}
      </div>
    </div>
  );
}
