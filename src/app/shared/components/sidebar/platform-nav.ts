import { SidebarNavItem } from './sidebar.component';

export const PLATFORM_NAV_ITEMS: readonly SidebarNavItem[] = [
  { label: 'Colegios', icon: 'domain', route: '/administracion-institucional', activeWithQuery: true },
  { label: 'Cortesías', icon: 'calendar_month', route: '/plataforma/cortesias' },
  { label: 'Usuarios', icon: 'manage_accounts', route: '/plataforma/usuarios' },
  { label: 'Estado del sistema', icon: 'monitor_heart', route: '/admin/system-status' },
  { label: 'Registros técnicos', icon: 'terminal', route: '/admin/logs' },
];
