import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { PlatformCredentialDelivery } from './platform-credential-delivery';

describe('platform credential delivery', () => {
  const endpoint = '/api/platform/schools/v1/credential-delivery';
  const key = 'chemicallab.school.delivery.42';
  const receipt = { operationId: '2b497901-dd0d-4308-9054-e478f59b3f35', recovery: true };
  const credential = { institutionId: 12, username: 'direccion', temporaryPassword: 'temporal-sintetica' };
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.removeItem(key);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), PlatformCredentialDelivery,
        { provide: AuthService, useValue: { currentUser: () => ({ userId: 42 }) } }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    sessionStorage.removeItem(key);
    http.verify();
  });

  it('starts without a prompt or lookup after a completed or discarded flow', () => {
    const flow = TestBed.inject(PlatformCredentialDelivery);
    flow.restore();
    expect(flow.pending()).toBe(false);
    http.expectNone(endpoint + '/status');
  });

  it('checks a stored receipt before showing a prompt and discards a stale receipt', async () => {
    sessionStorage.setItem(key, JSON.stringify(receipt));
    const flow = TestBed.inject(PlatformCredentialDelivery);
    flow.restore();
    expect(flow.pending()).toBe(false);
    http.expectOne(endpoint + '/status').flush(null, { status: 404, statusText: 'Not Found' });
    await Promise.resolve();
    expect(flow.pending()).toBe(false);
    expect(flow.blocked()).toBe(false);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('never displays the prompt during successful issuance and clears the receipt on completion', () => {
    const flow = TestBed.inject(PlatformCredentialDelivery);
    const client = TestBed.inject(HttpClient);
    flow.issue(receipt, client.post<typeof credential>('/issue', {}), () => {});
    expect(flow.pending()).toBe(false);
    http.expectOne('/issue').flush(credential);
    expect(flow.issued()).toEqual(credential);
    expect(flow.pending()).toBe(false);
    expect(sessionStorage.getItem(key)).not.toContain(credential.temporaryPassword);
    flow.clear();
    expect(flow.issued()).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('recovers the exact receipt after a lost response without another issuance', async () => {
    const flow = TestBed.inject(PlatformCredentialDelivery);
    const client = TestBed.inject(HttpClient);
    flow.issue(receipt, client.post<typeof credential>('/issue', {}), () => {});
    http.expectOne('/issue').error(new ProgressEvent('error'));
    await Promise.resolve();
    const status = http.expectOne(endpoint + '/status');
    expect(status.request.body).toEqual(receipt);
    status.flush(null, { status: 204, statusText: 'No Content' });
    expect(flow.pending()).toBe(true);
    flow.recover(() => {});
    const recovery = http.expectOne(endpoint);
    expect(recovery.request.body).toEqual(receipt);
    recovery.flush(credential);
    expect(flow.pending()).toBe(false);
    expect(flow.issued()).toEqual(credential);
    http.expectNone('/issue');
  });

  it('hides an issued password when its dialog closes and preserves the existing receipt', () => {
    const flow = TestBed.inject(PlatformCredentialDelivery);
    const client = TestBed.inject(HttpClient);
    flow.issue(receipt, client.post<typeof credential>('/issue', {}), () => {});
    http.expectOne('/issue').flush(credential);
    flow.hideIssued();
    expect(flow.issued()).toBeNull();
    expect(flow.pending()).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual(receipt);
    http.expectNone('/issue');
    http.expectNone(endpoint);
  });

  it('discards a verified pending delivery and does not request the password', () => {
    sessionStorage.setItem(key, JSON.stringify(receipt));
    const flow = TestBed.inject(PlatformCredentialDelivery);
    flow.restore();
    http.expectOne(endpoint + '/status').flush(null, { status: 204, statusText: 'No Content' });
    expect(flow.pending()).toBe(true);
    flow.clear();
    expect(flow.pending()).toBe(false);
    expect(sessionStorage.getItem(key)).toBeNull();
    http.expectNone(endpoint);
  });
});
