import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { TeacherScopeEvents } from '../../core/services/teacher-scope-events.service';
import { ClassChoice } from '../institutional-evaluations/catalog-api';
import { TeacherDashboardComponent } from './teacher-dashboard.component';

const roleUrl = '/api/institution-administration/v1/roles';
const choiceUrl = '/api/institutions/evaluation-catalog/NEW/v1/classes?after=0';
const roster = (group: ClassChoice) => `/api/institutions/${group.institutionId}/classes/${group.classId}/roster/v1`;
const legacy = 'chemicallab.teacher.section.48';
const preference = 'chemicallab.context.teacher.48';
const overview = (group: ClassChoice) =>
  `/api/institutions/${group.institutionId}/classes/${group.classId}/evaluation-catalog/NEW/v1/results-overview?after=0`;
const first: ClassChoice = { institutionId: 1, institutionName: 'Colegio A', classId: 7,
  className: '3.º A · Química', teacher: true, student: false };
const second: ClassChoice = { ...first, classId: 8, className: '3.º B · Química' };
const other: ClassChoice = { ...first, institutionId: 2, institutionName: 'Colegio B', classId: 9, className: '4.º A · Química' };

describe('El panel docente y su sección autorizada', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [TeacherDashboardComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), {
        provide: AuthService,
        useValue: { currentUser: () => ({ userId: 48, institutionalInstallation: true }), isAuthenticated: () => true },
      }],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.clear();
    try { http.verify(); } finally { TestBed.resetTestingModule(); }
  });

  function authorizations(items: ClassChoice[], schools = [{ institutionId: 1, name: 'Colegio A', status: 'ACTIVE' }]) {
    http.expectOne(choiceUrl).flush({ items, nextAfter: null });
    http.expectOne(roleUrl).flush({ teacher: true, teacherSchools: schools.length, teacherSchoolName: null, schools });
  }

  function summary(group: ClassChoice, students: number, pending: number | null = 0) {
    http.expectOne(roster(group)).flush({ students, createdEvaluations: 2, openEvaluations: 1 });
    const totals = http.expectOne(overview(group));
    if (pending === null) totals.flush(null, { status: 404, statusText: 'Not found' });
    else totals.flush({ items: [{ evaluationId: 1, pendingReview: pending }], nextAfter: null });
  }

  it('shows a useful empty state and never requests a global student summary', () => {
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    authorizations([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Colegio A');
    expect(fixture.nativeElement.textContent).toContain('Solicita una asignación');
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(0);
    http.expectNone(request => request.url.includes('/api/users/'));
  });

  it('restores the last section, cancels its pending query and keeps the current choice during a refresh', () => {
    localStorage.setItem(legacy, '1:8');
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    authorizations([first, second]);
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(1);
    expect(select.value).toBe('8');
    const pending = http.expectOne(roster(second));
    http.expectOne(overview(second));
    window.dispatchEvent(new Event('focus'));
    select.value = '7';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(pending.cancelled).toBe(true);
    summary(first, 17, 3);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('17');
    expect(fixture.nativeElement.textContent).toContain('Intentos por revisar');
    authorizations([first]);
    http.expectNone(roster(first));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(0);
    expect(fixture.nativeElement.textContent).toContain('17');
    expect(localStorage.getItem(preference)).toBe('1:7');
  });

  it('keeps the authorized view on a failed check and removes it once revocation is confirmed', () => {
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    authorizations([first]);
    fixture.detectChanges();
    summary(first, 17, null);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Intentos por revisar');
    window.dispatchEvent(new Event('focus'));
    http.expectOne(choiceUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    http.match(roleUrl);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Reintentar');
    expect(fixture.nativeElement.textContent).toContain('17');
    TestBed.inject(TeacherScopeEvents).notify(1, 7);
    authorizations([second]);
    fixture.detectChanges();
    summary(second, 1);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('17');
    expect(fixture.nativeElement.textContent).toContain('Ya no tienes acceso a 3.º A');
    expect(localStorage.getItem(preference)).toBe('1:8');
  });

  it('offers school and section selectors to a teacher of several schools and switches without mixing data', () => {
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    authorizations([first, second, other], [
      { institutionId: 1, name: 'Colegio A', status: 'ACTIVE' }, { institutionId: 2, name: 'Colegio B', status: 'ACTIVE' },
    ]);
    fixture.detectChanges();
    const selects = fixture.nativeElement.querySelectorAll('select') as NodeListOf<HTMLSelectElement>;
    expect(selects).toHaveLength(2);
    expect(selects[0].value).toBe('1');
    summary(first, 17);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('17');

    selects[0].value = '2';
    selects[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('17');
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toContain('4.º A · Química');
    summary(other, 5);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Colegio B');
    expect(localStorage.getItem(preference)).toBe('2:9');
  });

  it('shows a suspended school with its state instead of its sections', () => {
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    authorizations([], [{ institutionId: 3, name: 'Colegio Sierra', status: 'SUSPENDED' }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Colegio Sierra');
    expect(fixture.nativeElement.textContent).toContain('Suspendido');
    expect(fixture.nativeElement.textContent).toContain('está suspendido');
    http.expectNone(request => request.url.includes('/roster/'));
  });
});
