import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { PlatformSchoolComponent } from './platform-school.component';

describe('platform school detail refresh', () => {
  const api = '/api/platform/schools/v1';
  let route: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let http: HttpTestingController;
  let clock = 2_000;

  beforeEach(() => {
    route = new BehaviorSubject(convertToParamMap({ ficha: '11' }));
    TestBed.configureTestingModule({
      imports: [PlatformSchoolComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { currentUser: () => ({ userId: 982 }) } },
        { provide: ActivatedRoute, useValue: { queryParamMap: route } }],
    });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => { http.verify(); vi.restoreAllMocks(); });

  it('cancels a detail request for a school that was left before its response', () => {
    const fixture = TestBed.createComponent(PlatformSchoolComponent);
    const page = fixture.componentInstance;
    page.ngOnInit();
    const old = http.expectOne(api + '/11');
    route.next(convertToParamMap({ ficha: '12' }));
    expect(old.cancelled).toBe(true);
    http.expectOne(api + '/12').flush({ school: { id: 12 } });
    expect(page.detail()?.school.id).toBe(12);
  });

  it('coalesces focus events and lets the operator retry a failed refresh', () => {
    const fixture = TestBed.createComponent(PlatformSchoolComponent);
    const page = fixture.componentInstance;
    page.ngOnInit();
    http.expectOne(api + '/11').flush({ school: { id: 11, name: 'Antes' } });
    clock += 1_000;
    page.refreshOnFocus();
    page.refreshOnFocus();
    const refresh = http.expectOne(api + '/11');
    refresh.flush({}, { status: 503, statusText: 'Unavailable' });
    expect(page.detail()?.school.name).toBe('Antes');
    expect(page.detailError()).toContain('No se pudo cargar');
    page.refresh();
    http.expectOne(api + '/11').flush({ school: { id: 11, name: 'Después' } });
    expect(page.detail()?.school.name).toBe('Después');
    expect(page.detailError()).toBe('');
  });
});
