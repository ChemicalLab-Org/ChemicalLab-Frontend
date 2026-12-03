import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CourtesySchoolPickerComponent } from './courtesy-school-picker.component';

describe('courtesy school picker', () => {
  afterEach(() => vi.useRealTimers());

  it('loads eligible schools and cancels the old request as soon as the query changes', async () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [CourtesySchoolPickerComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CourtesySchoolPickerComponent);
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    const initial = http.expectOne('/api/platform/schools/v1/courtesy-options?search=');
    picker.search('Lima');
    expect(initial.cancelled).toBe(true);
    await vi.advanceTimersByTimeAsync(220);
    const lima = http.expectOne('/api/platform/schools/v1/courtesy-options?search=Lima');
    picker.search('Tacna');
    expect(lima.cancelled).toBe(true);
    expect(picker.options()).toEqual([]);
    await vi.advanceTimersByTimeAsync(220);
    const school = { id: 8, name: 'Colegio Tacna', administrativeStatus: 'SUSPENDED' };
    http.expectOne('/api/platform/schools/v1/courtesy-options?search=Tacna').flush([school]);
    const choose = vi.fn();
    picker.changed.subscribe(choose);
    picker.keydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    picker.keydown(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(choose).toHaveBeenCalledWith(school);
    expect(picker.expanded()).toBe(false);
    picker.search('otra');
    expect(choose).toHaveBeenLastCalledWith(null);
    fixture.destroy();
    http.verify();
  });
});
