import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Modal } from './ui';
import { toast } from './toast';

/** "Open in phone": QR code + copyable link of the current domain. */
export function OpenInPhoneModal({ onClose }: { onClose: () => void }) {
  const link = window.location.origin;
  const [qr, setQr] = useState('');
  useEffect(() => { QRCode.toDataURL(link, { width: 240, margin: 1 }).then(setQr).catch(() => setQr('')); }, [link]);
  const copy = () => {
    const done = () => toast('Link copied');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(done, () => toast('Copy failed', 'error'));
    else toast('Copy failed', 'error');
  };
  const local = /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
  return (
    <Modal title="Open in phone" onClose={onClose}>
      <div style={{ display: 'grid', gap: 12, justifyItems: 'center', textAlign: 'center' }}>
        <p className="muted" style={{ margin: 0 }}>Scan with your phone camera.</p>
        {qr ? <img src={qr} alt={`QR code for ${link}`} width={240} height={240} style={{ background: '#fff', borderRadius: 8, border: '1px solid var(--line)' }} /> : <div style={{ width: 240, height: 240 }} />}
        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
          <input readOnly value={link} aria-label="Link" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
          <button type="button" onClick={copy}>Copy</button>
        </div>
        {local && <p className="muted" style={{ margin: 0, fontSize: '.8rem' }}>This is a local address; a phone can open it only from the same network using this computer's IP.</p>}
      </div>
    </Modal>
  );
}
