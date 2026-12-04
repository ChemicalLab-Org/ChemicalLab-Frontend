import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { SystemStatusService, SystemHealth, ServiceStatus } from '../../../core/services/system-status.service';
import { SidebarComponent, SidebarNavItem } from '../../../shared/components/sidebar/sidebar.component';
import { PLATFORM_NAV_ITEMS } from '../../../shared/components/sidebar/platform-nav';
import { AuthResponse } from '../../../shared/models';

@Component({
  selector: 'app-system-status',
  standalone: true,
  imports: [SidebarComponent],
  styleUrls: ['./system-status.component.scss'],
  template: `
    <div class="layout">
      <app-sidebar
        [navItems]="navItems"
        [userName]="userName()"
        [userRole]="userRole"
        [userInitials]="userInitials()"
        [accountActions]="true" (onLogout)="handleLogout()" (onLogoutAll)="handleLogout(true)"
      />

      <main class="main">
        <header class="main__header">
          <div>
            <h1 class="main__title">Estado del sistema</h1>
            <p class="main__subtitle">Monitoreo técnico del backend y la base de datos.</p>
          </div>
          <button type="button" class="btn-refresh" (click)="refreshStatus()" [disabled]="loading()">
            <span class="material-icons">{{ loading() ? 'hourglass_empty' : 'refresh' }}</span>
            {{ loading() ? 'Verificando…' : 'Actualizar estado' }}
          </button>
        </header>

        <section class="status-grid">
          <!-- Frontend -->
          <div class="status-card">
            <div class="status-card__header">
              <div class="status-card__icon">
                <span class="material-icons">web</span>
              </div>
              <span class="badge badge--success">
                <span class="dot"></span>
                Disponible
              </span>
            </div>
            <div class="status-card__label">Frontend</div>
            <div class="status-card__detail">Aplicación web activa</div>
          </div>

          <!-- Backend -->
          <div class="status-card">
            <div class="status-card__header">
              <div class="status-card__icon">
                <span class="material-icons">dns</span>
              </div>
              @if (loading()) {
                <span class="badge badge--neutral">
                  <span class="dot"></span>
                  Verificando…
                </span>
              } @else {
                <span [class]="badgeClass(health()?.backend?.status)">
                  <span class="dot"></span>
                  {{ statusLabel(health()?.backend?.status) }}
                </span>
              }
            </div>
            <div class="status-card__label">Backend API</div>
            <div class="status-card__detail">
              {{ loading() ? 'Verificando conexión…' : 'Última verificación: ' + checkedAtLabel() }}
            </div>
          </div>

          <!-- Base de datos -->
          <div class="status-card">
            <div class="status-card__header">
              <div class="status-card__icon">
                <span class="material-icons">storage</span>
              </div>
              @if (loading()) {
                <span class="badge badge--neutral">
                  <span class="dot"></span>
                  Verificando…
                </span>
              } @else {
                <span [class]="badgeClass(health()?.database?.status)">
                  <span class="dot"></span>
                  {{ statusLabel(health()?.database?.status) }}
                </span>
              }
            </div>
            <div class="status-card__label">Base de datos</div>
            <div class="status-card__detail">
              @if (health()?.database?.latencyMs !== undefined && health()?.database?.latencyMs !== null) {
                PostgreSQL — {{ health()!.database!.latencyMs }} ms
              } @else if (health()?.database?.status === 'no-informado') {
                No reportado por el backend
              } @else {
                PostgreSQL
              }
            </div>
          </div>

        </section>

        @if (!loading() && health() !== null) {
          <div [class]="infoNoteClass()">
            <span class="material-icons">{{ infoNoteIcon() }}</span>
            {{ infoNoteMessage() }}
          </div>
        }


      </main>
    </div>
  `,
})
export class SystemStatusComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly statusService = inject(SystemStatusService);

  readonly navItems: readonly SidebarNavItem[] = PLATFORM_NAV_ITEMS;

  readonly userRole = 'Administrador general';

  private readonly storedUser = signal<AuthResponse | null>(this.readStoredUser());

  readonly userName = computed<string>(() => this.storedUser()?.username ?? 'Administrador');
  readonly userInitials = computed<string>(() => buildInitials(this.userName()));

  readonly loading = signal<boolean>(false);
  readonly health = signal<SystemHealth | null>(null);

  readonly checkedAtLabel = computed<string>(() => {
    const h = this.health();
    if (h === null) return '—';
    return h.checkedAt.toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  });

  readonly isOperativo = computed<boolean>(() => {
    const h = this.health();
    return h?.backend?.status === 'disponible' && h?.database?.status !== 'no-disponible';
  });

  readonly estadoGeneral = computed<string>(() => {
    if (this.loading()) return 'Verificando…';
    const h = this.health();
    if (h === null) return '—';
    if (h.backend.status !== 'disponible') return 'No disponible';
    if (h.database.status === 'no-disponible') return 'Degradado';
    if (h.database.status === 'con-problemas') return 'Con problemas';
    return 'Operativo';
  });

  infoNoteClass(): string {
    const h = this.health();
    if (h?.database?.status === 'no-disponible' || h?.backend?.status === 'no-disponible') {
      return 'info-note info-note--danger';
    }
    if (h?.database?.status === 'no-informado') {
      return 'info-note info-note--neutral';
    }
    return 'info-note info-note--success';
  }

  infoNoteIcon(): string {
    const h = this.health();
    if (h?.database?.status === 'no-disponible' || h?.backend?.status === 'no-disponible') {
      return 'warning';
    }
    return 'check_circle';
  }

  infoNoteMessage(): string {
    const h = this.health();
    if (h === null) return '';
    if (h.backend.status === 'no-disponible') {
      return 'No se pudo conectar con el backend. Verifica que el servidor esté en ejecución.';
    }
    if (h.database.status === 'no-disponible') {
      return 'La API respondió correctamente, pero no se pudo conectar a la base de datos.';
    }
    if (h.database.status === 'no-informado') {
      return 'La API respondió correctamente. El backend no reportó el estado detallado de la base de datos.';
    }
    return 'La API y la base de datos respondieron correctamente.';
  }

  ngOnInit(): void {
    this.refreshStatus();
  }

  refreshStatus(): void {
    this.loading.set(true);
    this.statusService.checkHealth().subscribe({
      next: (h) => {
        this.health.set(h);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      },
    });
  }

  badgeClass(status: ServiceStatus | undefined): string {
    if (status === 'disponible') return 'badge badge--success';
    if (status === 'con-problemas') return 'badge badge--warning';
    if (status === 'no-informado') return 'badge badge--neutral';
    return 'badge badge--danger';
  }

  statusLabel(status: ServiceStatus | undefined): string {
    if (status === 'disponible') return 'Disponible';
    if (status === 'con-problemas') return 'Con problemas';
    if (status === 'no-informado') return 'No informado';
    return 'No disponible';
  }

  handleLogout(all = false): void {
    this.authService.logout(all);
    void this.router.navigateByUrl('/auth/login');
  }

  private readStoredUser(): AuthResponse | null {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem('auth_user');
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as AuthResponse;
    } catch {
      return null;
    }
  }
}

function buildInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((p) => p.length > 0);
  if (parts.length === 0) return 'AD';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
