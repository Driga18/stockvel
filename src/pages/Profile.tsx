import { useState } from 'react';
import { useApp } from '../context';
import { Head } from '../components/ui';
import { roleLabel } from '../components/Layout';

export default function Profile() {
  const { session, api, run, reloadSession } = useApp();
  const me = session!.member;
  const [phone, setPhone] = useState(me.phone_e164 ?? '+27');
  const [optIn, setOptIn] = useState(me.whatsapp_opt_in);
  return (
    <div className="stack">
      <Head title="My profile" sub={`@${me.username} · ${me.full_name} · ${roleLabel(me.role)} · ${me.email ?? ''}`} />
      <form className="card form" style={{ maxWidth: 560 }} onSubmit={async e => { e.preventDefault(); if (await run(() => api.updateMyProfile({ phone_e164: phone, whatsapp_opt_in: optIn }), 'Profile saved.')) reloadSession(); }}>
        <h2>WhatsApp updates</h2>
        <div className="field"><label>WhatsApp number</label><input pattern="\+27\d{9}" title="+27 followed by 9 digits" value={phone} onChange={e => setPhone(e.target.value)} /></div>
        <label className="check"><input type="checkbox" checked={optIn} onChange={e => setOptIn(e.target.checked)} />
          <span>I agree that {session!.society.name} may send me WhatsApp messages about my payments, loans and the monthly ledger check. I can switch this off at any time. (POPIA consent)</span></label>
        <div><button className="btn primary">Save</button></div>
      </form>
    </div>
  );
}
