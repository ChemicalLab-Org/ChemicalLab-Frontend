export const environment = {
  production: true,
  apiUrl: '/api',
  wsUrl: `${window.location.origin}/ws`,
  // Solo la configuración `render` despierta el backend al abrir el acceso (ServerWakeService).
  wakeServerOnLogin: false
};
