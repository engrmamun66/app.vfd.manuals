import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { get } from '../lib/api';
import { useAnimatedClose } from './ui';

export interface Tutorial { id: number; title: string; description?: string | null; kind: 'youtube' | 'upload'; youtube_id?: string | null; size_bytes?: number | null }

export const VideoIcon = ({ size = 18 }: { size?: number }) => (
  <svg className="nav-ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="2" /><path d="M16 10l6-3v10l-6-3z" /></svg>
);

/** The playlist for a place: 'in' = inside the app (signed in), 'out' = login / registration page. */
export function useTutorials(scope: 'in' | 'out', enabled = true) {
  const [list, setList] = useState<Tutorial[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) { setList([]); return; }
    let alive = true;
    get('/tutorials', { scope }).then((r) => alive && setList(r)).catch(() => alive && setList([]));
    return () => { alive = false; };
  }, [scope, enabled, tick]);
  return { list, reload: () => setTick((t) => t + 1) };
}

export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** The player: a YouTube video through its embed code, or an uploaded file in a <video>. */
export function TutorialPlayer({ v }: { v: Tutorial }) {
  if (v.kind === 'youtube' && v.youtube_id)
    return <iframe key={v.id} className="tut-frame" src={`https://www.youtube-nocookie.com/embed/${v.youtube_id}?rel=0&modestbranding=1`} title={v.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />;
  return <video key={v.id} className="tut-frame" src={`/api/tutorials/${v.id}/file`} controls controlsList="nodownload" preload="metadata" playsInline />;
}

/** Full modal: the playlist on the left, the player on the right (stacked on a phone). */
export function TutorialsModal({ list, startId, onClose }: { list: Tutorial[]; startId?: number; onClose: () => void }) {
  const [closing, close] = useAnimatedClose(onClose);
  const [cur, setCur] = useState<number>(() => (startId && list.some((x) => x.id === startId) ? startId : list[0]?.id));
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const idx = Math.max(0, list.findIndex((x) => x.id === cur));
  const v = list[idx];
  return createPortal(
    <div className={`modal-bg tut-bg ${closing ? 'closing' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={`fs-modal tut-modal ${closing ? 'closing' : ''}`} role="dialog" aria-label="Video tutorials">
        <div className="tut-head">
          <b>Video Tutorials</b><span className="muted small-text">{list.length} video{list.length === 1 ? '' : 's'}</span>
          <span className="spacer" />
          <button type="button" className="small" onClick={close} aria-label="Close tutorials">Close</button>
        </div>
        <div className="tut-body">
          <nav className="tut-list" aria-label="Playlist">
            {list.map((x, i) => (
              <button key={x.id} type="button" className={`tut-item ${x.id === v?.id ? 'on' : ''}`} onClick={() => setCur(x.id)} aria-current={x.id === v?.id}>
                <span className="tut-thumb">{x.kind === 'youtube' && x.youtube_id ? <img src={youtubeThumb(x.youtube_id)} alt="" loading="lazy" /> : <VideoIcon size={22} />}<i>{i + 1}</i></span>
                <span className="tut-meta"><b>{x.title}</b>{x.description && <span>{x.description}</span>}</span>
              </button>
            ))}
          </nav>
          <section className="tut-stage">
            {v ? (
              <>
                <div className="tut-player"><TutorialPlayer v={v} /></div>
                <div className="tut-info">
                  <h3>{v.title}</h3>
                  {v.description && <p className="muted">{v.description}</p>}
                  <div className="row">
                    <button type="button" className="small" disabled={idx === 0} onClick={() => setCur(list[idx - 1].id)}>← Previous</button>
                    <button type="button" className="small" disabled={idx >= list.length - 1} onClick={() => setCur(list[idx + 1].id)}>Next →</button>
                  </div>
                </div>
              </>
            ) : <p className="muted" style={{ padding: 16 }}>No videos yet.</p>}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Landscape video cards (login / registration page, in place of the intro text). A click opens the playlist modal at that video. */
export function TutorialCards({ list }: { list: Tutorial[] }) {
  const [start, setStart] = useState<number | null>(null);
  if (!list.length) return null;
  return (
    <>
      <div className="tut-cards" role="list" aria-label="Video tutorials">
        {list.map((v) => (
          <button key={v.id} type="button" role="listitem" className="tut-card" onClick={() => setStart(v.id)} title={v.title}>
            <span className="tut-card-thumb">
              {v.kind === 'youtube' && v.youtube_id ? <img src={youtubeThumb(v.youtube_id)} alt="" loading="lazy" /> : <VideoIcon size={30} />}
              <span className="tut-play" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>
            </span>
            <b>{v.title}</b>
          </button>
        ))}
      </div>
      {start !== null && <TutorialsModal list={list} startId={start} onClose={() => setStart(null)} />}
    </>
  );
}

/** Button + modal for the sign-in card (phones, where the video cards are not shown). */
export function TutorialsButton({ list }: { list: Tutorial[] }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <>
      <button type="button" className="auth-tutorials" onClick={() => setOpen(true)}><VideoIcon size={16} /> Video tutorials <span className="badge dashed">{list.length}</span></button>
      {open && <TutorialsModal list={list} onClose={() => setOpen(false)} />}
    </>
  );
}
