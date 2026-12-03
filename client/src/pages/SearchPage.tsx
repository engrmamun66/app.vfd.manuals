import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../lib/api';
import { useModels } from '../lib/models';
import { usePremium } from '../lib/premium';
import { SearchResults, SearchSkeleton } from '../components/SearchResults';
import { ErrorBox, useAsync } from '../components/ui';

/** /search-results?q=…&models=1,2 — the header search (Enter) shows every result here, grouped by VFD model. */
export function SearchPage() {
  const [sp] = useSearchParams();
  const q = (sp.get('q') ?? '').trim();
  const models = sp.get('models') ?? '';
  const regex = sp.get('regex') === '1';
  const nav = useNavigate();
  const [top, setTop] = useState(0); // the result header sticks right under the top bar
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.topbar');
    if (!bar) return;
    const upd = () => setTop(bar.offsetHeight);
    upd();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(upd);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  const { allModels, label } = useModels();
  const { searchLocked, openPlans } = usePremium();
  const { data, error, loading } = useAsync(() => (!searchLocked && q ? get('/search', { q, ...(models ? { models } : {}), ...(regex ? { regex: '1' } : {}) }) : Promise.resolve(null)), [q, models, regex, searchLocked]);
  const scope = models.split(',').map((id) => allModels.find((m) => m.id === Number(id))).filter(Boolean).map((m) => label(m!));
  return (
    <div className="page" style={{ ['--sr-top' as any]: `${top}px` }}>
      <h1>Search results</h1>
      {searchLocked && <p>Search is a Pro feature. <button type="button" onClick={() => openPlans('Search is a Pro feature.')}>See plans</button></p>}
      {!q && !searchLocked && <p className="muted">Type something in the search box above and press Enter.</p>}
      <ErrorBox e={error} />
      {loading && q && <div className="card" style={{ padding: 0 }}><SearchSkeleton full /></div>}
      {data && !loading && <div className="card" style={{ padding: 0 }}><SearchResults full data={data} scope={scope} onGo={(to) => nav(to)} onClose={() => nav(-1)} /></div>}
    </div>
  );
}
