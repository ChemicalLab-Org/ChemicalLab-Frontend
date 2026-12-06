import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgreementDocumentsComponent } from './agreement-documents.component';
import { InstitutionalAgreementsComponent } from './institutional-agreements.component';
import { AgreementDocument, AgreementItem } from '../../core/services/agreements.service';

const document = (id: number, kind: AgreementDocument['kind'], institutionId: number | null = null): AgreementDocument => ({
  id, code: `document-${id}`, kind, version: 1, title: `${kind} ${institutionId ?? 'personal'}`, sha256: 'a'.repeat(64),
  publishedAt: '2026-11-30T12:00:00Z', changeSummary: 'Version inicial', required: kind === 'TERMS' || kind === 'INSTITUTIONAL',
  institutionId, institutionName: institutionId ? `School ${institutionId}` : null,
});

describe('public documents and scoped institutional decisions', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<unknown>;
  const data: Record<string, unknown> = {};
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear();
    for (const key of Object.keys(data)) delete data[key];
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data }, paramMap: of(convertToParamMap({})) } }] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { fixture?.destroy(); http.verify(); sessionStorage.clear(); localStorage.clear(); });

  it('presents document cards without a redundant link to the current list', async () => {
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([document(1, 'TERMS'), document(2, 'NOTICE')]); await fixture.whenStable();
    const links = [...fixture.nativeElement.querySelectorAll('a')] as HTMLAnchorElement[];
    expect(links.some(link => link.getAttribute('href') === '/acuerdos')).toBe(false);
    expect(links.some(link => link.getAttribute('href') === '/acuerdos/1')).toBe(true);
    expect(links.some(link => link.getAttribute('href') === '/acuerdos/2')).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('.document-card')).toHaveLength(2);
  });

  it('opens the current privacy text directly from its stable link', async () => {
    data['kind'] = 'NOTICE';
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([document(1, 'TERMS'), document(2, 'NOTICE')]);
    http.expectOne('/api/agreements/public/2').flush({ document: document(2, 'NOTICE'), body: 'Published privacy information.' });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('NOTICE');
    expect(fixture.nativeElement.textContent).toContain('Published privacy information.');
    expect(fixture.nativeElement.querySelectorAll('.document-card')).toHaveLength(0);
  });

  const notice = (id: number, code: string) => ({ ...document(id, 'NOTICE'), code, title: code === 'aviso-de-privacidad' ? 'Aviso de privacidad' : 'Información y autorizaciones para familias' });

  it('shows the privacy notice, not the family one, on /privacidad and links visibly to the family page', async () => {
    data['kind'] = 'NOTICE'; data['code'] = 'aviso-de-privacidad';
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([document(1, 'TERMS'), notice(5, 'informacion-y-autorizaciones-familiares'), notice(6, 'aviso-de-privacidad')]);
    http.expectOne('/api/agreements/public/6').flush({ document: notice(6, 'aviso-de-privacidad'), body: '## Datos\n\nTexto del aviso.\n\n## Familias\n\nOtro apartado.' });
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Aviso de privacidad');
    expect(fixture.nativeElement.querySelectorAll('.document-card')).toHaveLength(0);
    const family = fixture.nativeElement.querySelector('a.document-related') as HTMLAnchorElement;
    expect(family.getAttribute('href')).toBe('/familias');
    expect(family.textContent).toContain('Información y autorizaciones para familias');
    expect(fixture.nativeElement.querySelector('nav[aria-label="Índice del documento"]')).not.toBeNull();
  });

  it('keeps the family information on its own route with a link back to the privacy notice', async () => {
    data['kind'] = 'NOTICE'; data['code'] = 'informacion-y-autorizaciones-familiares';
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([notice(6, 'aviso-de-privacidad'), notice(5, 'informacion-y-autorizaciones-familiares')]);
    http.expectOne('/api/agreements/public/5').flush({ document: notice(5, 'informacion-y-autorizaciones-familiares'), body: 'Información para familias.' });
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Información y autorizaciones para familias');
    expect((fixture.nativeElement.querySelector('a.document-related') as HTMLAnchorElement).getAttribute('href')).toBe('/privacidad');
  });

  it('does not show the family text on /privacidad when only the family notice is published, nor the reverse', async () => {
    data['kind'] = 'NOTICE'; data['code'] = 'aviso-de-privacidad';
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([notice(5, 'informacion-y-autorizaciones-familiares')]); await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Este documento aún no está publicado');
    http.expectNone('/api/agreements/public/5');
  });

  it('does not invent legal text when the selected document is not published', async () => {
    data['kind'] = 'TERMS';
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([document(2, 'NOTICE')]); await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Este documento aún no está publicado');
    http.expectNone('/api/agreements/public/1');
  });

  it('shows a useful error when a public document cannot be retrieved', async () => {
    data['kind'] = 'TERMS';
    fixture = TestBed.createComponent(AgreementDocumentsComponent); fixture.detectChanges();
    http.expectOne('/api/agreements/public').flush([document(1, 'TERMS')]);
    http.expectOne('/api/agreements/public/1').flush({}, { status: 503, statusText: 'Unavailable' }); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('No pudimos abrir el documento');
  });

  it('separates the school contract from personal onboarding and keeps its decision scoped', async () => {
    const view = TestBed.createComponent(InstitutionalAgreementsComponent); fixture = view;
    view.componentRef.setInput('institutionId', 10); fixture.detectChanges();
    const schoolA: AgreementItem = { document: document(3, 'INSTITUTIONAL', 10), subjectId: null, decisionAuthority: 'INSTITUTION', currentAction: null };
    const schoolB: AgreementItem = { ...schoolA, document: document(4, 'INSTITUTIONAL', 20) };
    http.expectOne('/api/agreements/account').flush({ enabled: true, globalBlocked: false, items: [
      { document: document(1, 'TERMS'), subjectId: 1, decisionAuthority: 'SELF', currentAction: 'ACCEPT' }, schoolA, schoolB,
    ] }); await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('School 10');
    expect(fixture.nativeElement.textContent).not.toContain('School 20');
    expect(fixture.nativeElement.textContent).not.toContain('TERMS personal');
    http.expectNone('/api/agreements/account/history');
    const read = [...fixture.nativeElement.querySelectorAll('button')].find((button: any) => button.textContent.trim() === 'Leer documento') as HTMLButtonElement;
    read.click(); http.expectOne('/api/agreements/account/versions/3').flush({ document: schoolA.document, body: 'School A contract.' }); fixture.detectChanges();
    const accept = [...fixture.nativeElement.querySelectorAll('button')].find((button: any) => button.textContent.trim() === 'Aceptar contrato institucional') as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    (fixture.nativeElement.querySelector('input[type=checkbox]') as HTMLInputElement).click(); fixture.detectChanges(); accept.click();
    const request = http.expectOne('/api/agreements/account/versions/3/decisions');
    expect(request.request.body).toEqual({ subjectId: null, action: 'ACCEPT', requestId: expect.any(String) });
    request.flush({ id: 101 });
    http.expectOne('/api/agreements/account').flush({ enabled: true, globalBlocked: false, items: [{ ...schoolA, currentAction: 'ACCEPT' }, schoolB] });
    http.expectNone('/api/agreements/account/versions/4/decisions');
  });

  it('preserves optional withdrawal without mixing it into initial personal terms', async () => {
    data['personalConsents'] = true;
    fixture = TestBed.createComponent(InstitutionalAgreementsComponent); fixture.detectChanges();
    const consent: AgreementItem = { document: document(8, 'CONSENT', 10), subjectId: 2, decisionAuthority: 'GUARDIAN', currentAction: 'GRANT' };
    http.expectOne('/api/agreements/account').flush({ enabled: true, globalBlocked: false, items: [consent] }); await fixture.whenStable();
    const read = fixture.nativeElement.querySelector('article button') as HTMLButtonElement;
    read.click(); http.expectOne('/api/agreements/account/versions/8').flush({ document: consent.document, body: 'Specific optional purpose.' }); fixture.detectChanges();
    const withdraw = [...fixture.nativeElement.querySelectorAll('button')].find((button: any) => button.textContent.trim() === 'Retirar autorización') as HTMLButtonElement;
    withdraw.click();
    const request = http.expectOne('/api/agreements/account/versions/8/decisions'); expect(request.request.body.action).toBe('WITHDRAW');
    request.flush({ id: 102 }); http.expectOne('/api/agreements/account').flush({ enabled: true, globalBlocked: false, items: [{ ...consent, currentAction: 'WITHDRAW' }] });
  });
});
