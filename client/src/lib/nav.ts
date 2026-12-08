/** Sidebar structure, shared by the app shell and the Super Admin "Premium settings" page (which lists the menus that can be locked). */
export interface NavSection { title?: string; items: [string, string, boolean?][] }

export function mainSections(taxonomy: any[] | null | undefined): NavSection[] {
  const navCats = (taxonomy ?? []).filter((c: any) => c.show_nav);
  const isComm = (c: any) => c.slug === 'modbus-rs485';
  const toItem = (c: any): [string, string, boolean] => [`/kb/${c.slug}`, c.name, true];
  const kbCats = navCats.filter((c: any) => !isComm(c));
  return [
    { items: [['/', 'Dashboard']] },
    { title: 'Knowledge Base', items: [['/parameters', 'All Parameters'], ...kbCats.map(toItem), ['/knowledge', 'My categories']] },
    { title: 'Diagnostics', items: [['/knowledge/fault', 'Faults / Alarms'], ['/knowledge/warning', 'Warnings'], ['/knowledge/troubleshooting', 'Troubleshooting']] },
    { title: 'Installation & Wiring', items: [['/knowledge/wiring', 'Wiring & Terminals'], ['/knowledge/installation', 'Installation'], ['/knowledge/safety', 'Safety']] },
    { title: 'Technical Reference', items: [['/knowledge/specification', 'Specifications'], ['/knowledge/maintenance', 'Maintenance'], ['/knowledge/note', 'Notes']] },
    { title: 'Modbus & RS485', items: [['/rtu-data-registers', 'RTU - Data Registers'], ['/modbus/communication', 'Communication Settings'], ['/knowledge/communication', 'Communication'], ['/modbus/converter', 'Address Converter']] },
    { title: 'Research', items: [['/compare', 'Multi-Brand Comparison'], ['/bookmarks', 'Research Bookmarks'], ['/annotations', 'My Annotations']] },
    { title: 'Documentation Library', items: [['/library', 'Manuals']] },
  ];
}

export const ADMIN_HOME = '/superadmin';
export const isAdminPath = (p: string) => p === ADMIN_HOME || p.startsWith(ADMIN_HOME + '/');

/** Everything that belongs to the Super Admin lives under /superadmin. */
export const adminSections: NavSection[] = [
  { title: 'Premium', items: [['/superadmin/pricing', 'Pricing'], ['/superadmin/subscriptions', 'Subscriptions'], ['/superadmin/payments', 'Payments'], ['/superadmin/premium', 'Premium Settings']] },
  { title: 'Content', items: [['/superadmin/verification', 'Verification Center'], ['/superadmin/content', 'Content & Order'], ['/superadmin/model-tabs', 'Model Tabs']] },
  { title: 'Users', items: [['/superadmin/users', 'Users & Monitoring'], ['/superadmin/emails', 'Send Emails'], ['/superadmin/requests', 'User Requests'], ['/superadmin/logs', 'Activity & Audit']] },
  { title: 'System', items: [['/superadmin/settings', 'Application Settings'], ['/superadmin/cache', 'Page Cache'], ['/superadmin/tutorials', 'Video Tutorials']] },
];
