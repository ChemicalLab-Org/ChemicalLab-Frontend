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
const preference = 'chemicallab.teacher.section.48';
const first: ClassChoice = { institutionId: 1, institutionName: 'Colegio A', classId: 7,
  className: '3.º A · Química', teacher: true, student: false };
const second: ClassChoice = { ...first, classId: 8, className: '3.º B · Química' };

describe('El panel docente y su sección autorizada', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    localStorage.removeItem(preference);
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
    localStorage.removeItem(preference);
    try { http.verify(); } finally { TestBed.resetTestingModule(); }
  });

  function authorizations(items: ClassChoice[]) {
    http.expectOne(roleUrl).flush({ teacherSchools: 1, teacherSchoolName: 'Colegio A' });
    http.expectOne(choiceUrl).flush({ items, nextAfter: null });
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
    localStorage.setItem(preference, '1:8');
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    authorizations([first, second]);
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(1);
    expect(select.value).toBe('8');
    const pending = http.expectOne(roster(second));
    window.dispatchEvent(new Event('focus'));
    select.value = '7';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(pending.cancelled).toBe(true);
    http.expectOne(roster(first)).flush({ students: 17, createdEvaluations: 2, openEvaluations: 1 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('17');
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
    http.expectOne(roster(first)).flush({ students: 17, createdEvaluations: 0, openEvaluations: 0 });
    fixture.detectChanges();
    window.dispatchEvent(new Event('focus'));
    http.expectOne(roleUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Reintentar');
    expect(fixture.nativeElement.textContent).toContain('17');
    TestBed.inject(TeacherScopeEvents).notify(1, 7);
    authorizations([second]);
    http.expectOne(roster(second)).flush({ students: 1, createdEvaluations: 0, openEvaluations: 0 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('17');
    expect(fixture.nativeElement.textContent).toContain('Ya no tienes acceso a 3.º A');
    expect(localStorage.getItem(preference)).toBe('1:8');
  });

  it('shows the exception for a historical teacher with multiple institutions', () => {
    const fixture = TestBed.createComponent(TeacherDashboardComponent);
    http.expectOne(roleUrl).flush({ teacherSchools: 2 });
    fixture.detectChanges();
    http.expectNone(choiceUrl);
    expect(fixture.nativeElement.textContent).toContain('más de un colegio');
    expect(fixture.nativeElement.querySelectorAll('select')).toHaveLength(0);
  });
});
