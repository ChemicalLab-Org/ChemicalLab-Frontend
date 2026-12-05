import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassChoice } from '../../features/institutional-evaluations/catalog-api';
import { InstitutionContextService } from './institution-context.service';
import { StudentScopeService } from './student-scope.service';
import { SECTION_FEED_POLL_MS, WhiteboardSectionFeed } from './whiteboard-section-feed.service';

const transport = vi.hoisted(() => ({ clients: [] as any[] }));
vi.mock('@stomp/stompjs', () => ({
  Client: class {
    connectHeaders: Record<string, string> = {};
    callbacks = new Map<string, (message: any) => void>();
    activate = vi.fn();
    deactivate = vi.fn().mockResolvedValue(undefined);
    subscribe(destination: string, callback: (message: any) => void) { this.callbacks.set(destination, callback); }
    constructor(config: unknown) { Object.assign(this, config); transport.clients.push(this); }
  },
}));

const sectionA: ClassChoice = { institutionId: 7, institutionName: 'Colegio', classId: 9, className: 'A', student: true, teacher: false };
const sectionB: ClassChoice = { ...sectionA, classId: 10, className: 'B' };

@Component({ selector: 'app-host', standalone: true, template: '', providers: [WhiteboardSectionFeed] })
class HostComponent { readonly feed = inject(WhiteboardSectionFeed); }

describe('WhiteboardSectionFeed', () => {
  const section = signal<ClassChoice | null>(sectionA);
  beforeEach(() => {
    vi.useFakeTimers();
    transport.clients.length = 0;
    section.set(sectionA);
    sessionStorage.setItem('auth_token', 'token');
    TestBed.configureTestingModule({
      providers: [
        { provide: InstitutionContextService, useValue: { section } },
        { provide: StudentScopeService, useValue: { studentMode: true } },
      ],
    });
  });
  afterEach(() => { vi.useRealTimers(); sessionStorage.clear(); });

  function host() {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    TestBed.tick();
    const changes = vi.fn();
    fixture.componentInstance.feed.changes.subscribe(changes);
    return { fixture, feed: fixture.componentInstance.feed, changes };
  }

  it('subscribes to the section channel and reloads on every notice', async () => {
    const { changes } = host();
    const client = transport.clients[0];
    await client.beforeConnect();
    expect(client.connectHeaders).toEqual({ Authorization: 'Bearer token', 'board-scope': '7/9/section/student' });
    client.onConnect();
    expect([...client.callbacks.keys()]).toEqual(['/topic/institutions/7/classes/9/whiteboards/v1/section']);
    client.callbacks.get('/topic/institutions/7/classes/9/whiteboards/v1/section')!({ body: '{}' });
    vi.advanceTimersByTime(400);
    expect(changes).toHaveBeenCalledTimes(1);
    // Conectado: no hay sondeo de respaldo.
    vi.advanceTimersByTime(SECTION_FEED_POLL_MS * 2);
    expect(changes).toHaveBeenCalledTimes(1);
  });

  it('polls every 15 s while the socket is down and catches up once after reconnecting', async () => {
    const { changes } = host();
    const client = transport.clients[0];
    await client.beforeConnect();
    client.onConnect();
    client.onWebSocketClose({ code: 1006 });
    vi.advanceTimersByTime(SECTION_FEED_POLL_MS + 400);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(client.deactivate).not.toHaveBeenCalled();
    client.onConnect();
    vi.advanceTimersByTime(400);
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('leaves the previous section channel when the selector changes', () => {
    const { fixture } = host();
    const first = transport.clients[0];
    section.set(sectionB);
    TestBed.tick();
    expect(first.deactivate).toHaveBeenCalled();
    expect(transport.clients).toHaveLength(2);
    fixture.destroy();
    expect(transport.clients[1].deactivate).toHaveBeenCalled();
  });
});
