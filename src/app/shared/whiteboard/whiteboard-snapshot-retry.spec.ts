import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { StudentWhiteboardRecordComponent } from '../../features/student/whiteboards/student-whiteboard-record.component';
import { TeacherWhiteboardEditorComponent } from '../../features/teacher/whiteboards/teacher-whiteboard-editor.component';

describe('Captura final de la pizarra', () => {
  let http: HttpTestingController;
  const session = { id: 1, name: 'Ficticia', status: 'CLOSED', snapshotAvailable: true, teacherName: 'Docente', grade: 5,
    section: 'A', createdAt: null, closedAt: null, description: null };
  const snapshot = () => http.expectOne(request => request.url.endsWith('/1/snapshot'));
  const detail = (body: object) => http.match(request => /\/1(\/detail)?$/.test(request.url)).forEach(request => request.flush(body));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:ficticio'), revokeObjectURL: vi.fn() }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }), queryParamMap: convertToParamMap({}) } } },
      { provide: AuthService, useValue: { currentUser: signal({ username: 'ficticio' }), currentRole: signal('DOCENTE'), getToken: () => null, logout: vi.fn() } },
    ] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const screens = [
    { role: 'docente', type: TeacherWhiteboardEditorComponent, body: { session, participants: [] }, none: { session: { ...session, snapshotAvailable: false }, participants: [] } },
    { role: 'alumna', type: StudentWhiteboardRecordComponent, body: session, none: { ...session, snapshotAvailable: false } },
  ] as const;
  for (const screen of screens) {
    const open = (body: object) => {
      const fixture = TestBed.createComponent<unknown>(screen.type as any);
      fixture.detectChanges(); detail(body); fixture.detectChanges();
      return { text: () => { fixture.detectChanges(); return fixture.nativeElement.textContent as string; }, root: fixture.nativeElement as HTMLElement };
    };
    it(`${screen.role}: un fallo de carga no se anuncia como ausencia y se puede reintentar`, () => {
      const { text, root } = open(screen.body);
      snapshot().flush(new Blob(), { status: 500, statusText: 'Error' });
      expect(text()).toContain('La captura está guardada, pero no se pudo cargar');
      expect(text()).not.toContain('No hay');
      ([...root.querySelectorAll('button')].find(button => button.textContent!.includes('Reintentar')) as HTMLButtonElement).click();
      snapshot().flush(new Blob(['x'], { type: 'image/png' })); text();
      expect(root.querySelector('img[alt="Captura final de la pizarra"]')).not.toBeNull();
    });
    it(`${screen.role}: si el servidor está ocupado reintenta sola dos veces y después avisa`, () => {
      const { text } = open(screen.body);
      for (let attempt = 0; attempt < 3; attempt++) {
        snapshot().flush(new Blob(), { status: 503, statusText: 'Busy' });
        if (attempt < 2) expect(text()).toContain('Cargando captura');
        vi.advanceTimersByTime(8000);
      }
      expect(text()).toContain('no se pudo cargar');
      http.expectNone(request => request.url.endsWith('/1/snapshot'));
    });
    it(`${screen.role}: sin captura guardada lo dice y no la pide`, () => {
      const { text } = open(screen.none);
      expect(text()).toMatch(/No hay (una )?captura/); expect(text()).not.toContain('Reintentar');
      http.expectNone(request => request.url.endsWith('/1/snapshot'));
    });
  }

  it('docente: al descubrir el cierre por resincronización vuelve a leer la sesión y muestra la captura', () => {
    const fixture = TestBed.createComponent(TeacherWhiteboardEditorComponent);
    const component: any = fixture.componentInstance;
    component.sessionId = 1; component.institutional = true;
    component.session.set({ ...session, status: 'ACTIVE', snapshotAvailable: false });
    component.loadBoardState();
    http.expectOne(request => request.url.endsWith('/1/state')).flush({ status: 'CLOSED', interactionEnabled: false, stateJson: null, revision: 1 });
    detail({ session, participants: [] });
    snapshot().flush(new Blob(['x'], { type: 'image/png' }));
    expect(component.snapshotUrl()).toBe('blob:ficticio');
  });
});
