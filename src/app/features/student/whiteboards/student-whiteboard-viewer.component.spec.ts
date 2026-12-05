import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { InstitutionContextService } from '../../../core/services/institution-context.service';
import { StudentScopeService } from '../../../core/services/student-scope.service';
import { StudentWhiteboardRealtimeService } from '../../../core/services/student-whiteboard-realtime.service';
import { StudentWhiteboardViewerComponent } from './student-whiteboard-viewer.component';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('StudentWhiteboardViewerComponent draw events', () => {
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  function viewer(studentMode: boolean) {
    const sent: any[] = [];
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { currentUser: signal({ role: 'ESTUDIANTE' }), getToken: () => 'token' } },
      { provide: StudentScopeService, useValue: { studentMode } },
      { provide: InstitutionContextService, useValue: { section: signal({ institutionId: 1, classId: 1 }) } },
    ] });
    vi.spyOn(StudentWhiteboardViewerComponent.prototype, 'ngOnInit').mockImplementation(() => {});
    const component: any = TestBed.createComponent(StudentWhiteboardViewerComponent).componentInstance;
    vi.spyOn(component, 'ensureCanvas').mockReturnValue(null);
    vi.spyOn(component, 'renderStroke').mockImplementation(() => {});
    // El servicio en vivo lo provee el propio componente: se intercepta el envío sin abrir el socket.
    vi.spyOn(component.realtime as StudentWhiteboardRealtimeService, 'sendDraw').mockImplementation(event => { sent.push(event); });
    component.session.set({ status: 'ACTIVE', canInteract: true });
    component.publishStroke([{ x: 1, y: 1 }, { x: 5, y: 5 }]);
    return sent;
  }

  it('sends the UUID the section channel requires when opened from the student panel route', () => {
    const [event] = viewer(true);
    // El servidor institucional solo acepta un UUID exacto como identificador de la operación.
    expect(event.eventType).toBe('DRAW');
    expect(event.clientEventId).toMatch(UUID);
  });

  it('keeps the prefixed identifiers of the legacy routes', () => {
    const [event] = viewer(false);
    expect(event.clientEventId).toMatch(/^evt-/);
  });
});
