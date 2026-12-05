import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Client } from '@stomp/stompjs';
import { Observable, Subject, debounceTime } from 'rxjs';
import SockJS from 'sockjs-client';
import { environment } from '../../../environments/environment';
import { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { AuthService } from './auth.service';
import { InstitutionContextService } from './institution-context.service';
import { SessionCleanupService } from './session-cleanup.service';
import { StudentScopeService } from './student-scope.service';

/** Cada cuánto se consulta la lista si el aviso en vivo no está disponible (solo con la pestaña visible). */
export const SECTION_FEED_POLL_MS = 15000;

/**
 * Avisos de las pizarras de la sección activa (creadas, cerradas o con otro estado) para la lista del alumno.
 * <p>
 * Usa el canal STOMP de la sección (`colegio/sección/section/student`), que el servidor autoriza solo con una
 * matrícula vigente en esa sección. Si el socket cae, STOMP reintenta y, mientras tanto, se consulta la lista cada
 * {@link SECTION_FEED_POLL_MS} ms con la pestaña visible. Al cambiar de sección se cierra el canal anterior.
 */
@Injectable()
export class WhiteboardSectionFeed {
  private readonly auth = inject(AuthService);
  private readonly context = inject(InstitutionContextService);
  private readonly changes$ = new Subject<void>();
  private client: Client | null = null;
  private key = '';
  private connectedOnce = false;
  /** El canal en vivo está conectado (sin sondeo de respaldo). */
  readonly live = signal(false);
  /** Momento de avisar a la lista; varias notificaciones seguidas se agrupan. */
  readonly changes: Observable<void> = this.changes$.pipe(debounceTime(300));

  constructor() {
    const enabled = inject(StudentScopeService).studentMode;
    const unregister = inject(SessionCleanupService).register(() => this.disconnect());
    const poll = setInterval(() => {
      if (this.key && !this.live() && visible()) this.changes$.next();
    }, SECTION_FEED_POLL_MS);
    const onVisible = () => { if (this.key && !this.live() && visible()) this.changes$.next(); };
    document.addEventListener('visibilitychange', onVisible);
    if (enabled) effect(() => {
      const section = this.context.section();
      untracked(() => this.follow(section));
    });
    inject(DestroyRef).onDestroy(() => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      unregister();
      this.disconnect();
      this.key = '';
    });
  }

  private follow(section: ClassChoice | null): void {
    const key = section ? `${section.institutionId}/${section.classId}` : '';
    if (key === this.key) return;
    this.disconnect();
    this.key = key;
    if (section) this.connect(section);
  }

  private connect(section: ClassChoice): void {
    const header = `${section.institutionId}/${section.classId}/section/student`;
    const topic = `/topic/institutions/${section.institutionId}/classes/${section.classId}/whiteboards/v1/section`;
    this.connectedOnce = false;
    const client = new Client({
      webSocketFactory: () => new SockJS(environment.wsUrl),
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      beforeConnect: async () => {
        if (this.client !== client) return;
        const token = this.auth.getToken();
        if (!token) { this.disconnect(); return; }
        client.connectHeaders = { Authorization: `Bearer ${token}`, 'board-scope': header };
      },
      onConnect: () => {
        if (this.client !== client) return;
        client.subscribe(topic, () => { if (this.client === client) this.changes$.next(); });
        this.live.set(true);
        // Tras una reconexión pudo perderse un aviso: se recarga una vez.
        if (this.connectedOnce) this.changes$.next();
        this.connectedOnce = true;
      },
      onWebSocketClose: (event: CloseEvent) => {
        if (this.client !== client) return;
        this.live.set(false);
        // Sin acceso a la sección o sesión inválida: no se insiste; el sondeo y la lista muestran el estado real.
        if (event.code === 4003 || event.code === 4001) { this.client = null; void client.deactivate(); }
      },
      onStompError: () => { if (this.client === client) this.live.set(false); },
    });
    this.client = client;
    client.activate();
  }

  private disconnect(): void {
    const client = this.client;
    this.client = null;
    this.live.set(false);
    if (client) void client.deactivate();
  }
}

function visible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}
