import { QueryPage } from '../../shared/models/query-page.models';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { requireSnapshotImage, retryWhenBusy } from '../../shared/utils/safe-file.util';
import { environment } from '../../../environments/environment';
import { WhiteboardViewContext } from './whiteboard-view-context';
import {
  WhiteboardBoardStateResponse,
  WhiteboardGlobalInteractionRequest,
  WhiteboardParticipantInteractionRequest,
  WhiteboardParticipantResponse,
  WhiteboardSessionCreateRequest,
  WhiteboardSessionDetailResponse,
  WhiteboardSessionResponse,
} from '../../shared/models';

/**
 * Servicio REST de la pizarra interactiva para el rol DOCENTE.
 * Consume los endpoints bajo /api/whiteboards/teacher. El token JWT lo agrega el
 * authInterceptor; el docente se identifica en el backend a partir del usuario
 * autenticado, nunca de la URL. El transporte en vivo del dibujo va por WebSocket
 * (ver TeacherWhiteboardRealtimeService); este servicio solo gestiona la sesión.
 */
@Injectable({ providedIn: 'root' })
export class TeacherWhiteboardService {
  private readonly http = inject(HttpClient);
  private readonly context = inject(WhiteboardViewContext, { optional: true });
  private get baseUrl(): string { return `${environment.apiUrl}${this.context?.path ?? '/whiteboards'}/teacher`; }

  /** Lista las sesiones de pizarra del docente autenticado (activas, pausadas, cerradas). */
  listSessions(page=0): Observable<QueryPage<WhiteboardSessionResponse>> {
    return this.http.get<QueryPage<WhiteboardSessionResponse>>(this.baseUrl,{params:{page,size:25}});
  }

  /** Crea una nueva sesión (nombre, grado, sección, descripción opcional). Nace ACTIVE. */
  createSession(request: WhiteboardSessionCreateRequest): Observable<WhiteboardSessionResponse> {
    const body = this.context ? { name: request.name, description: request.description } : request;
    return this.http.post<WhiteboardSessionResponse>(this.baseUrl, body, this.context?.command());
  }

  /** Detalle de una sesión propia: metadata más la lista de participantes. */
  getSessionDetail(sessionId: number): Observable<WhiteboardSessionDetailResponse> {
    return this.http.get<WhiteboardSessionDetailResponse>(`${this.baseUrl}/${sessionId}`);
  }

  /** Pausa una sesión activa (bloquea el dibujo). */
  pauseSession(sessionId: number): Observable<WhiteboardSessionResponse> {
    return this.http.post<WhiteboardSessionResponse>(`${this.baseUrl}/${sessionId}/pause`, {}, this.context?.command());
  }

  /** Reanuda una sesión pausada. */
  resumeSession(sessionId: number): Observable<WhiteboardSessionResponse> {
    return this.http.post<WhiteboardSessionResponse>(`${this.baseUrl}/${sessionId}/resume`, {}, this.context?.command());
  }

  /**
   * Finaliza la sesión enviando la captura final del lienzo como imagen (PNG/JPG).
   * El backend la recibe en multipart bajo la parte "snapshot". CLOSED es terminal.
   */
  closeSession(sessionId: number, snapshot: Blob, fileName: string, revision = 0): Observable<WhiteboardSessionResponse> {
    const formData = new FormData();
    formData.append('snapshot', snapshot, fileName);
    const options = this.context ? { ...this.context.command(), params: { revision } } : undefined;
    return this.http.post<WhiteboardSessionResponse>(`${this.baseUrl}/${sessionId}/close`, formData, options);
  }

  /** Activa/desactiva el permiso global de interacción de la sesión. */
  updateGlobalInteraction(
    sessionId: number,
    request: WhiteboardGlobalInteractionRequest
  ): Observable<WhiteboardSessionResponse> {
    return this.http.patch<WhiteboardSessionResponse>(
      `${this.baseUrl}/${sessionId}/interaction`,
      request, this.context?.command()
    );
  }

  /** Cambia el permiso individual de interacción de un alumno (FOLLOW_GLOBAL/ALLOWED/BLOCKED). */
  updateParticipantInteraction(
    sessionId: number,
    studentId: number,
    request: WhiteboardParticipantInteractionRequest
  ): Observable<WhiteboardParticipantResponse> {
    return this.http.patch<WhiteboardParticipantResponse>(
      `${this.baseUrl}/${sessionId}/participants/${studentId}/interaction`,
      request, this.context?.command()
    );
  }

  /** Lista los participantes (alumnos unidos) de una sesión. */
  listParticipants(sessionId: number): Observable<WhiteboardParticipantResponse[]> {
    return this.http.get<WhiteboardParticipantResponse[]>(
      `${this.baseUrl}/${sessionId}/participants`
    );
  }

  /** Descarga la captura final de una sesión cerrada como imagen (blob). */
  getSnapshot(sessionId: number): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/${sessionId}/snapshot`, { responseType: 'blob' }).pipe(retryWhenBusy(), map(requireSnapshotImage));
  }

  /**
   * Guarda el estado actual del lienzo (trazos + textos serializados) de una sesión en vivo.
   * Se envía de forma debounced para que un alumno que entra tarde o recarga lo reconstruya.
   */
  saveBoardState(sessionId: number, stateJson: string): Observable<WhiteboardBoardStateResponse> {
    return this.http.put<WhiteboardBoardStateResponse>(`${this.baseUrl}/${sessionId}/state`, {
      stateJson,
    });
  }

  /** Obtiene el estado actual del lienzo de una sesión en vivo (para restaurar al recargar). */
  getBoardState(sessionId: number): Observable<WhiteboardBoardStateResponse> {
    return this.http.get<WhiteboardBoardStateResponse>(`${this.baseUrl}/${sessionId}/state`);
  }
}
