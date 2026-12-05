import { useEffect, useMemo, useState } from 'react';
import { get, post } from '../lib/api';
import { Crumbs, ErrorBox, Loading, useAsync } from '../components/ui';
import { confirmDialog } from '../components/dialogs';
import { toast } from '../components/toast';

const SEGMENTS = [
  ['all', 'All users'], ['free', 'Free users'], ['payment_due', 'Payment due users'], ['subscribers', 'Subscribed users'],
  ['online', 'Online users'], ['offline', 'Offline users'], ['long_time_not_logged', 'Long time not logged in'],
  ['everyday_login', 'Everyday login users (last 7 days)'], ['max_10_logins', '10 or fewer logins'],
] as const;
const TEMPLATES = [
  { key: 'thanks', name: 'Give thanks for using our apps', segment: 'all', subject: 'Thank you for using VFD Knowledge Hub', body: 'Hello {{name}},\n\nThank you for using VFD Knowledge Hub. We appreciate having you as part of our community. We are continuing to improve the app and its technical resources.\n\nBest regards,\nVFD Knowledge Hub team' },
  { key: 'request_pro', name: 'Requesting for Pro version', segment: 'free', subject: 'Get more from VFD Knowledge Hub with Pro', body: 'Hello {{name}},\n\nThank you for using VFD Knowledge Hub. Pro gives you access to additional features and research tools. You can review the available plans and prices in the app under Premium → Pricing.\n\nIf you have questions, reply to this email or send us a message from Settings.\n\nBest regards,\nVFD Knowledge Hub team' },
  { key: 'payment_due', name: 'Due: subscription payment notice', segment: 'payment_due', subject: 'Your VFD Knowledge Hub subscription is nearing its renewal date', body: 'Hello {{name}},\n\nOur records show that your subscription is due to end on {{subscription_end_date}}. To continue uninterrupted access, please review your plan and payment instructions in the app under Premium → Subscriptions.\n\nIf you have already paid, you can ignore this reminder.\n\nBest regards,\nVFD Knowledge Hub team' },
  { key: 'subscriber_thanks', name: 'Give super thanks to subscribed users', segment: 'subscribers', subject: 'Thank you for supporting VFD Knowledge Hub', body: 'Hello {{name}},\n\nA special thank you for subscribing to VFD Knowledge Hub. Your support helps us maintain and improve this technical resource for the VFD community.\n\nWe appreciate your trust in us.\n\nBest regards,\nVFD Knowledge Hub team' },
  { key: 'price_change', name: 'Subscription price increase warning', segment: 'subscribers', subject: 'Notice: upcoming VFD Knowledge Hub subscription price change', body: 'Hello {{name}},\n\nWe are writing to let you know that the subscription price will change to [new price] starting [effective date]. Your current paid period remains active through its stated end date.\n\nPlease review the current plans in the app under Premium → Pricing. If you have questions, contact us through Settings → Send message.\n\nBest regards,\nVFD Knowledge Hub team' },
  { key: 'custom', name: 'Custom', segment: 'all', subject: '', body: '' },
] as const;
type Segment = (typeof SEGMENTS)[number][0];
type Recipient = { id: number; email: string; display_name: string | null; company: string | null; last_login_at: string | null; login_count: number };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function AdminEmails() {
  const [templateKey, setTemplateKey] = useState<string>('thanks');
  const template = TEMPLATES.find((t) => t.key === templateKey)!;
  const [segment, setSegment] = useState<Segment>('all');
  const [q, setQ] = useState('');
  const [subject, setSubject] = useState<string>(template.subject);
  const [body, setBody] = useState<string>(template.body);
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const { data: recipients, error: recipientError, loading } = useAsync<Recipient[]>(() => get('/admin/email-campaigns/recipients', { segment, q }), [segment, q]);
  const { data: history, error: historyError, reload: reloadHistory } = useAsync<any>(() => get('/admin/email-campaigns'), []);

  useEffect(() => {
    const selectedTemplate = TEMPLATES.find((t) => t.key === templateKey)!;
    setSubject(selectedTemplate.subject);
    setBody(selectedTemplate.body);
    setSegment(selectedTemplate.segment as Segment);
    setSelected([]);
  }, [templateKey]);
  useEffect(() => setSelected([]), [segment, q]);

  const previewBody = useMemo(() => {
    const example = body.replace(/\{\{\s*name\s*\}\}/gi, 'Alex Morgan').replace(/\{\{\s*subscription_end_date\s*\}\}/gi, '15 January 2027');
    const safe = esc(example).split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px;line-height:1.6">${p.replace(/\n/g, '<br>')}</p>`).join('');
    return `<!doctype html><html><body style="margin:0;background:#f4f6f8;font:15px Arial,sans-serif;color:#20252b"><div style="max-width:620px;margin:24px auto;background:#fff;border:1px solid #e2e6ea;border-radius:10px;overflow:hidden"><div style="padding:20px 24px;border-bottom:1px solid #e2e6ea"><img src="/favicon.svg" width="42" height="42" style="vertical-align:middle;margin-right:12px"><b style="font-size:18px">VFD Knowledge Hub</b></div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:26px 24px">${safe}</td></tr></table><footer style="padding:18px 24px;background:#f8f9fa;border-top:1px solid #e2e6ea;color:#66717c;font-size:12px;line-height:1.6"><img src="/neta-logo.jpg" width="34" height="34" style="vertical-align:middle;margin-right:8px">Powered by NETA · Nur Engineering Technology &amp; Automation<br>This message is sent to a VFD Knowledge Hub account holder. Delivery status is recorded; email opens and clicks are not tracked.</footer></div></body></html>`;
  }, [body]);
  const previewSubject = subject.replace(/\{\{\s*name\s*\}\}/gi, 'Alex Morgan').replace(/\{\{\s*subscription_end_date\s*\}\}/gi, '15 January 2027');

  const send = async (mode: 'selected' | 'segment') => {
    const count = mode === 'selected' ? selected.length : recipients?.length ?? 0;
    if (!count || (mode === 'selected' && count > 500)) return;
    if (templateKey === 'price_change' && /\[[^\]]+\]/.test(`${subject}\n${body}`)) return toast('Fill in the new price and effective date before sending.', 'error');
    if (!(await confirmDialog(`Send “${subject}” to ${count} ${mode === 'selected' ? 'selected' : SEGMENTS.find(([k]) => k === segment)?.[1]}? This will send real email messages.` , { confirmLabel: 'Send emails' }))) return;
    setBusy(true);
    try {
      const result = await post('/admin/email-campaigns', { templateKey, segment, subject, body, mode, q: mode === 'segment' ? q : undefined, userIds: mode === 'selected' ? selected : undefined });
      toast(`Email campaign finished: ${result.sent} sent, ${result.failed} failed`);
      setSelected([]);
      reloadHistory();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not send the campaign', 'error'); }
    finally { setBusy(false); }
  };
  const toggleAll = () => {
    const ids = (recipients ?? []).slice(0, 500).map((u) => u.id);
    setSelected((old) => old.length === ids.length && ids.every((id) => old.includes(id)) ? [] : ids);
  };

  return <div className="page">
    <Crumbs items={[{ label: 'Super Admin' }, { label: 'Users & Monitoring', to: '/superadmin/users' }, { label: 'Send Emails' }]} />
    <h1>Send Emails</h1>
    <p className="muted prose">Choose a template and recipient group, edit the message, then review the branded preview before sending. Lists include enabled, non-deleted user accounts. Recipient groups are evaluated when the email is sent.</p>
    <div className="ud-sections">
      <section>
        <h3>Recipients</h3>
        <div className="row" style={{ alignItems: 'end' }}>
          <label className="field" style={{ flex: 1 }}>Email template<select value={templateKey} onChange={(e) => setTemplateKey(e.target.value)}>{TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
          <label className="field" style={{ flex: 1 }}>Recipient group<select value={segment} onChange={(e) => setSegment(e.target.value as Segment)}>{SEGMENTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        </div>
        <p className="small-text muted">Payment due: active subscription ends within 7 days. Long time not logged in: no login or last login 30+ days ago. Everyday login: logged in on 7 distinct days in the last 7 days. 10 or fewer logins: account login count is at most 10.</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <input aria-label="Search recipients" placeholder="Search email, name, or company" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="small" onClick={toggleAll} disabled={!recipients?.length}>{recipients && recipients.length > 500 ? 'Select / clear first 500' : 'Select / clear all shown'}</button>
          <span className="small-text muted">{selected.length} selected / {recipients?.length ?? 0} matches</span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 300, overflow: 'auto' }}><table><thead><tr><th></th><th>User</th><th>Last login</th><th>Logins</th></tr></thead><tbody>
          {recipients?.map((u) => <tr key={u.id}><td><input type="checkbox" checked={selected.includes(u.id)} onChange={(e) => setSelected((old) => e.target.checked ? [...old, u.id] : old.filter((id) => id !== u.id))} aria-label={`Select ${u.email}`} /></td><td>{u.email}<div className="small-text muted">{[u.display_name, u.company].filter(Boolean).join(' · ')}</div></td><td className="small-text">{u.last_login_at ? new Date(u.last_login_at).toLocaleDateString() : 'Never'}</td><td>{u.login_count}</td></tr>)}
          {!loading && recipients?.length === 0 && <tr><td colSpan={4} className="empty">No eligible users found.</td></tr>}
        </tbody></table></div>
        {(loading || recipientError) && (recipientError ? <ErrorBox e={recipientError} /> : <Loading />)}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
          <button className="small" disabled={busy || selected.length === 0 || selected.length > 500} onClick={() => send('selected')}>Send to selected ({selected.length})</button>
          <button className="small primary" disabled={busy || !recipients?.length} onClick={() => send('segment')}>Send to all matches ({recipients?.length ?? 0})</button>
        </div>
        {selected.length > 500 && <p className="small-text muted">Send to selected is limited to 500 users. Use “Select first 500” or send the full filtered group.</p>}
      </section>
      <section>
        <h3>Message</h3>
        <label className="field">Subject<input maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <label className="field">Email text<textarea rows={10} maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <p className="small-text muted">Available placeholders: <code>{'{{name}}'}</code>, <code>{'{{subscription_end_date}}'}</code>. They are filled in for each recipient; the preview shows example values.</p>
        <h3>Email preview</h3>
        <div className="small-text muted" style={{ marginBottom: 6 }}><b>Subject:</b> {previewSubject || '(no subject)'}</div>
        <iframe title="Email preview" srcDoc={previewBody} sandbox="allow-same-origin" style={{ width: '100%', height: 420, border: '1px solid var(--line)', borderRadius: 8, background: '#fff' }} />
      </section>
    </div>
    <section style={{ marginTop: 20 }}>
      <h2>Campaign history</h2>
      {historyError && <ErrorBox e={historyError} />}
      <p className="small-text muted">Tracking policy v{history?.policy?.version ?? 1}: {history?.policy?.policy_text ?? 'Delivery status is recorded; opens and clicks are not tracked.'}</p>
      <div className="table-wrap"><table><thead><tr><th>Date</th><th>Template</th><th>Group</th><th>Subject</th><th>Sent</th><th>Failed</th></tr></thead><tbody>
        {history?.campaigns?.map((c: any) => <tr key={c.id}><td className="small-text">{new Date(c.created_at).toLocaleString()}</td><td>{TEMPLATES.find((t) => t.key === c.template_key)?.name ?? c.template_key}</td><td>{SEGMENTS.find(([k]) => k === c.segment)?.[1] ?? c.segment}</td><td>{c.subject}</td><td>{c.delivered}/{c.recipient_count}</td><td>{c.failed}</td></tr>)}
        {history && !history.campaigns.length && <tr><td colSpan={6} className="empty">No email campaigns sent.</td></tr>}
      </tbody></table></div>
    </section>
  </div>;
}
