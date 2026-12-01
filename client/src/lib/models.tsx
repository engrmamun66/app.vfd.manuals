import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get } from './api';
import { useAuth } from './auth';
import { useAsync } from '../components/ui';
import { usePremium } from './premium';

/** Default tab label: model name without the trailing parenthetical, e.g. "FRENIC-Mini (FRN0001 …)" → "FRENIC-Mini". */
export const shortName = (name: string) => name.replace(/\s*\(.*$/, '').trim() || name;
const APP_TITLE = 'VFD Knowledge Base';
export interface ModelRow { id: number; name: string; brand: string; new_until?: string | null; [k: string]: any }
/** A VFD manual that is collected but not imported yet: shown as an "Incoming" tab. */
export interface IncomingRow { brand: string; name: string; label: string }
export const incomingKey = (i: IncomingRow) => `${i.brand}|${i.name}`;
interface Ctx {
  /** Models switched On (shown as tabs). */
  models: ModelRow[];
  /** Every model, including ones the user switched Off (for the settings table). */
  allModels: ModelRow[];
  isOn(id: number): boolean;
  /** Selected model id (persisted per user in the DB); null = all models. */
  selected: number | null;
  select(id: number | null): Promise<void>;
  /** Short tab label: the user's alias, else the model name. */
  label(m: ModelRow): string;
  /** The user's icon shown before the tab name ('' = none). */
  icon(m: ModelRow): string;
  /** Super Admin defaults (tab label, order); the user's own settings override them. */
  defaults: { aliases: Record<string, string>; order: number[] };
  reloadDefaults(): void;
  /** Collected but not imported yet. */
  incoming: IncomingRow[];
  /** The Incoming tab the user opened (key from incomingKey), or null. While set, pages show a "coming soon" message instead of their content. */
  incomingSel: string | null;
  selectIncoming(key: string | null): void;
  reloadModels(): void;
  /** Imported / active model totals (Super Admin settings); displayed = models.length. */
  counts: { imported: number; active: number };
}
const ModelsCtx = createContext<Ctx>({ models: [], allModels: [], isOn: () => true, selected: null, select: async () => {}, label: (m) => m.name, icon: () => '', defaults: { aliases: {}, order: [] }, reloadDefaults: () => {}, incoming: [], incomingSel: null, selectIncoming: () => {}, reloadModels: () => {}, counts: { imported: 0, active: 0 } });
export const useModels = () => useContext(ModelsCtx);

export function ModelsProvider({ children }: { children: ReactNode }) {
  const { settings, updateSettings } = useAuth();
  const { data, reload: reloadModels } = useAsync<ModelRow[]>(() => get('/models'), []);
  const { data: defData, reload: reloadDefaults } = useAsync<{ aliases: Record<string, string>; order: number[]; incoming?: IncomingRow[]; counts?: { imported: number; active: number } }>(() => get('/models-defaults'), []);
  const [incomingSel, setIncomingSel] = useState<string | null>(null);
  const incoming = defData?.incoming ?? [];
  const defaults = defData ?? { aliases: {}, order: [] };
  const { modelLocked } = usePremium();
  const order = (settings?.model_order ?? []) as number[];
  // the user's own order first, then the Super Admin default order, then the rest in list order
  const rank = (id: number) => { const u = order.indexOf(id), d = defaults.order.indexOf(id); return u >= 0 ? u : 1e6 + (d >= 0 ? d : 1e5); };
  const allModels = [...(data ?? [])].sort((a, b) => rank(a.id) - rank(b.id));
  const off = ((settings?.hidden_models ?? []) as number[]);
  const models = allModels.filter((m) => !off.includes(m.id));
  const aliases = (settings?.model_aliases ?? {}) as Record<string, string>;
  const icons = (settings?.model_icons ?? {}) as Record<string, string>;
  const stored = (settings?.selected_model ?? null) as number | null;
  const value = useMemo<Ctx>(
    () => ({
      models,
      allModels,
      isOn: (id) => !off.includes(id),
      // a stored id that no longer exists / is hidden falls back to "all"
      selected: data && stored !== null && (!models.some((m) => m.id === stored) || modelLocked(stored)) ? null : stored,
      select: (id) => { setIncomingSel(null); return updateSettings({ selected_model: id }); },
      counts: { imported: defData?.counts?.imported ?? 0, active: defData?.counts?.active ?? 0 },
      incoming,
      incomingSel: incomingSel && incoming.some((i) => incomingKey(i) === incomingSel) ? incomingSel : null,
      selectIncoming: setIncomingSel,
      reloadModels: () => { reloadModels(); reloadDefaults(); },
      label: (m) => aliases[String(m.id)] || defaults.aliases[String(m.id)] || shortName(m.name),
      icon: (m) => icons[String(m.id)] || '',
      defaults,
      reloadDefaults,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, defData, incomingSel, stored, settings?.model_aliases, settings?.model_icons, settings?.hidden_models, settings?.model_order],
  );
  // browser page title follows the selected model, same text as the tab tooltip: "Brand Model · VFD Knowledge Base"
  const selModel = value.selected !== null ? models.find((m) => m.id === value.selected) : undefined;
  useEffect(() => {
    document.title = selModel ? `${selModel.brand} ${selModel.name} · ${APP_TITLE}` : APP_TITLE;
    return () => { document.title = APP_TITLE; };
  }, [selModel?.id, selModel?.brand, selModel?.name]);
  return <ModelsCtx.Provider value={value}>{children}</ModelsCtx.Provider>;
}
