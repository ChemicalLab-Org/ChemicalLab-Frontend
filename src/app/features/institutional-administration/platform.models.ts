import { environment } from '../../../environments/environment';

export type AdministrativeStatus = 'ENABLED' | 'PENDING' | 'SUSPENDED';
export type CommercialTerm = 'TRIAL' | 'PAID' | 'COURTESY' | 'NONE';

export const PLATFORM_API = environment.apiUrl + '/platform';
export const SCHOOL_API = PLATFORM_API + '/schools/v1';
export const USER_SUPPORT_API = PLATFORM_API + '/users/v1/support';
export const MEMBER_ROLE_LABELS = {
  ADMIN_INSTITUCION: 'Administrador institucional',
  GESTOR_USUARIOS: 'Administración delegada · Gestión de usuarios',
  COORDINADOR_ACADEMICO: 'Administración delegada · Coordinación académica',
  DOCENTE: 'Docente',
  ESTUDIANTE: 'Alumno',
} as const;
export type MemberRole = keyof typeof MEMBER_ROLE_LABELS;

export function memberRoleLabel(role: string): string {
  return MEMBER_ROLE_LABELS[role as MemberRole] ?? role;
}
export const ADMINISTRATIVE_LABELS: Record<AdministrativeStatus, string> = {
  ENABLED: 'Habilitado', PENDING: 'Pendiente de habilitación', SUSPENDED: 'Suspendido',
};
export const TERM_LABELS: Record<CommercialTerm, string> = {
  TRIAL: 'Prueba inicial', PAID: 'Período pagado', COURTESY: 'Cortesía', NONE: 'Sin vigencia',
};
export const ACCESS_WARNINGS: Partial<Record<AdministrativeStatus, string>> = {
  PENDING: 'El colegio seguirá sin acceso hasta que se habilite.',
  SUSPENDED: 'El colegio seguirá sin acceso mientras dure la suspensión.',
};
