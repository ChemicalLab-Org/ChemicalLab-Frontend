import { Component, EventEmitter, Input, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs/operators';
import { ExamSessionService } from '../../../core/services/exam-session.service';

export interface SidebarNavItem {
  readonly label: string;
  readonly icon: string;
  readonly route: string;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly activeWithQuery?: boolean;
  /**
   * Identificador de acción para ítems que no navegan a una ruta (p. ej. "Salir del
   * intento"). Si está presente, al pulsar el ítem se emite `onAction` con este valor en
   * vez de navegar.
   */
  readonly action?: string;
}

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [RouterLink],
  styleUrls: ['./sidebar.component.scss'],
  host: { '[class.account-sidebar]': 'accountActions' },
  template: `
    <aside class="sidebar" [class.sidebar--expanded]="expanded()">
      <div class="sidebar__brand">
        <div class="sidebar__logo">
          <span class="material-icons">science</span>
        </div>
        <div class="sidebar__brand-text">
          <div class="sidebar__brand-title">ChemicalLab</div>
          <div class="sidebar__brand-subtitle">Laboratorio Digital</div>
        </div>
      </div>

      @if (accountActions) {
        <button type="button" class="sidebar__menu" [attr.aria-expanded]="expanded()"
          (click)="expanded.set(!expanded())">
          <span class="material-icons" aria-hidden="true">menu</span> Menú
        </button>
      }
      <div class="sidebar__divider"></div>

      <nav class="sidebar__nav">
        @for (item of navItems; track item.route) {
          @let active = item.selected ?? isActive(item.route, item.activeWithQuery);
          <a
            class="sidebar__nav-item"
            [class.sidebar__nav-item--active]="active"
            [class.sidebar__nav-item--disabled]="item.disabled"
            [attr.href]="item.disabled || item.action ? null : item.route"
            [attr.role]="item.action ? 'button' : null"
            [attr.tabindex]="item.action && !item.disabled ? 0 : null"
            (keydown.enter)="activateAction($event, item)"
            (keydown.space)="activateAction($event, item)"
            [attr.aria-current]="active ? 'page' : null"
            [attr.title]="item.disabled ? 'Próximamente' : null"
            (click)="onNavClick($event, item)"
          >
            @if (active) {
              <span class="sidebar__nav-indicator"></span>
            }
            <span class="material-icons sidebar__nav-icon">{{ item.icon }}</span>
            <span class="sidebar__nav-label">{{ item.label }}</span>
          </a>
        }
      </nav>

      <div class="sidebar__footer">
        <div class="sidebar__divider"></div>
        @if (!examActive()) {
          <a class="sidebar__nav-item" routerLink="/soporte">
            <span class="material-icons sidebar__nav-icon" aria-hidden="true">help_outline</span>
            <span class="sidebar__nav-label">Ayuda y soporte</span>
          </a>
        }

        <div class="sidebar__user">
          <div class="sidebar__avatar">{{ userInitials }}</div>
          <div class="sidebar__user-info">
            <div class="sidebar__user-name">{{ userName }}</div>
            <div class="sidebar__user-role">{{ userRole }}</div>
          </div>
        </div>

        <button type="button" class="sidebar__logout" (click)="handleLogout()">
          <span class="material-icons sidebar__nav-icon">logout</span>
          <span>Cerrar sesión</span>
        </button>
        @if (accountActions && !examActive()) {
          <button type="button" class="sidebar__logout" (click)="accountDialog.showModal()">
            <span class="material-icons sidebar__nav-icon" aria-hidden="true">manage_accounts</span>
            <span>Mi cuenta y seguridad</span>
          </button>
          <a class="sidebar__nav-item sidebar__privacy" routerLink="/privacidad">Privacidad</a>
          <dialog #accountDialog class="account-dialog" aria-labelledby="account-title" (close)="confirmAll.set(false)">
            <h2 id="account-title">Mi cuenta y seguridad</h2>
            @if (confirmAll()) {
              <p>Se cerrarán todas las sesiones de tu cuenta, incluida la de este dispositivo.</p>
              <button type="button" class="account-dialog__primary" (click)="accountDialog.close(); onLogoutAll.emit()">Cerrar sesión en todos los dispositivos</button>
              <button type="button" (click)="confirmAll.set(false)">Volver</button>
            } @else {
              <a routerLink="/auth/change-password" (click)="accountDialog.close()">Cambiar contraseña</a>
              <button type="button" (click)="confirmAll.set(true)">Cerrar sesión en todos los dispositivos</button>
              <button type="button" (click)="accountDialog.close()">Cerrar</button>
            }
          </dialog>
        }
      </div>
    </aside>
  `,
})
export class SidebarComponent {
  @Input({ required: true }) navItems: readonly SidebarNavItem[] = [];
  @Input({ required: true }) userName = '';
  @Input({ required: true }) userRole = '';
  @Input({ required: true }) userInitials = '';
  @Input() accountActions = false;
  @Output() readonly onLogoutAll = new EventEmitter<void>();

  @Output() readonly onLogout = new EventEmitter<void>();
  /** Se emite cuando se pulsa un ítem con `action` (en vez de navegar). */
  @Output() readonly onAction = new EventEmitter<string>();

  private readonly router = inject(Router);
  private readonly currentUrl = signal<string>(this.router.url);
  readonly expanded = signal(false);
  readonly confirmAll = signal(false);
  protected readonly examActive = inject(ExamSessionService).active;

  readonly activeUrl = computed(() => this.currentUrl());

  constructor() {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((event) => this.currentUrl.set(event.urlAfterRedirects));
  }

  isActive(route: string, activeWithQuery = false): boolean {
    if (route === '') {
      return false;
    }

    const url = this.activeUrl();
    const current = activeWithQuery ? url.split(/[?#]/, 1)[0] : url;
    if (route === '/') {
      return current === '/' || current === '';
    }
    if (route === '/evaluations') {
      return (
        current === '/evaluations' ||
        (current.startsWith('/evaluations/') && !current.startsWith('/evaluations/results'))
      );
    }
    return current === route || current.startsWith(route + '/');
  }

  activateAction(event: Event, item: SidebarNavItem): void {
    if (item.action) this.onNavClick(event, item);
  }

  onNavClick(event: Event, item: SidebarNavItem): void {
    event.preventDefault();
    if (item.disabled) {
      return;
    }
    if (item.action) {
      this.expanded.set(false);
      this.onAction.emit(item.action);
      return;
    }
    void this.router.navigateByUrl(item.route);
  }

  handleLogout(): void {
    this.onLogout.emit();
  }
}
