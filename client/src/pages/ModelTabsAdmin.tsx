import { Crumbs } from '../components/ui';
import { ModelAliases } from '../components/SettingsModal';

/** Super Admin: default tab names and order of the models for every user. */
export function ModelTabsAdmin() {
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Admin' }, { label: 'Model Tabs' }]} />
      <h1>Model Tabs</h1>
      <ModelAliases defaultMode />
    </div>
  );
}
