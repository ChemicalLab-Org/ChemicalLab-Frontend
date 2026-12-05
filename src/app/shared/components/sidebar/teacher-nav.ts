import { SidebarNavItem } from './sidebar.component';

/**
 * Navegación lateral del docente. Fuente única para mantener el mismo orden y
 * estado de los enlaces en todas las pantallas del rol DOCENTE.
 */
export const TEACHER_NAV_ITEMS: readonly SidebarNavItem[] = [
  { label: 'Inicio', icon: 'home', route: '/teacher-dashboard' },
  { label: 'Mis estudiantes', icon: 'group', route: '/teacher/students' },
  { label: 'Tabla periódica', icon: 'science', route: '/periodic-table' },
  { label: 'Formación de compuestos', icon: 'biotech', route: '/compounds' },
  { label: 'Contenidos conceptuales', icon: 'library_books', route: '/teacher/concepts' },
  { label: 'Pizarra interactiva', icon: 'draw', route: '/teacher/whiteboards' },
  { label: 'Evaluaciones', icon: 'grading', route: '/teacher/evaluations' },
  { label: 'Resultados', icon: 'bar_chart', route: '/teacher/results' },
  { label: 'Restablecer contraseñas', icon: 'lock_reset', route: '/teacher/passwords' },
];

export const INSTITUTIONAL_TEACHER_ROUTES: Readonly<Record<string, string>> = {
  '/teacher/students': '/docencia/estudiantes',
  '/teacher/concepts': '/docencia/contenidos',
  '/teacher/evaluations': '/docencia/evaluaciones',
  '/teacher/results': '/docencia/resultados',
  '/teacher/whiteboards': '/docencia/pizarras',
  '/teacher/passwords': '/docencia/contrasenas',
  '/periodic-table': '/docencia/tabla-periodica',
  '/compounds': '/docencia/formacion-compuestos',
};
