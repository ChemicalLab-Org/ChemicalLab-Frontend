const actions: Record<string, string> = {
  INSTITUTION_CREATED: 'Alta del colegio', INSTITUTION_UPDATED: 'Datos del colegio actualizados',
  INSTITUTION_RESUMED: 'Colegio habilitado', INSTITUTION_SUSPENDED: 'Colegio suspendido',
  PRINCIPAL_DESIGNATED: 'Designación del administrador principal', PRINCIPAL_REPLACED: 'Sustitución del principal',
  PRINCIPAL_RECOVERED: 'Recuperación de acceso del principal', REPRESENTATION_VERIFIED: 'Representación verificada',
  MEMBERSHIP_CREATED: 'Alta de usuario', MEMBER_RENAMED: 'Nombre actualizado',
  MEMBERSHIP_SUSPEND: 'Usuario suspendido', MEMBERSHIP_RESUME: 'Usuario reactivado', MEMBERSHIP_END: 'Baja de usuario',
  ORDINARY_PASSWORD_RESET: 'Restablecimiento de contraseña', PERIOD_CREATED: 'Período creado', PERIOD_CLOSED: 'Período cerrado',
  CLASS_CREATED: 'Sección creada', CLASS_CLOSED: 'Sección cerrada', ENROLLMENT_CREATED: 'Matrícula registrada',
  ENROLLMENT_ENDED: 'Matrícula finalizada', TEACHING_ASSIGNED: 'Docente asignado', TEACHING_ENDED: 'Asignación docente finalizada',
  PLATFORM_USER_CREATE: 'Alta por soporte', PLATFORM_USER_EDIT: 'Edición por soporte',
  PLATFORM_USER_RESUME: 'Reactivación por soporte', PLATFORM_USER_SUSPEND: 'Suspensión por soporte',
  EVALUATIONS_FACULTY_GRANTED: 'Permiso de evaluaciones concedido', EVALUATIONS_FACULTY_REVOKED: 'Permiso de evaluaciones revocado',
  CONTENT_FACULTY_GRANTED: 'Permiso de contenidos concedido', CONTENT_FACULTY_REVOKED: 'Permiso de contenidos revocado',
};

export function auditAction(action: string, roles: Record<string, string>): string {
  const grant = /^(ROLE_GRANTED_|ROLE_REVOKED_)(.+)$/.exec(action);
  if (grant) return (grant[1] === 'ROLE_GRANTED_' ? 'Rol concedido · ' : 'Rol revocado · ') + (roles[grant[2]] || 'Rol histórico');
  return actions[action] || 'Operación registrada';
}
