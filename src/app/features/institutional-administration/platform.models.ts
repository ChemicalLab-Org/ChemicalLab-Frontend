import { environment } from '../../../environments/environment';

export type AdministrativeStatus = 'ENABLED' | 'PENDING' | 'SUSPENDED';
export type CommercialTerm = 'TRIAL' | 'PAID' | 'COURTESY' | 'NONE';

export const PLATFORM_API = environment.apiUrl + '/platform';
export const SCHOOL_API = PLATFORM_API + '/schools/v1';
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
