import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TeacherWhiteboardService } from '../../core/services/teacher-whiteboard.service';
import { StudentWhiteboardService } from '../../core/services/student-whiteboard.service';
import { TeacherWhiteboardRealtimeService } from '../../core/services/teacher-whiteboard-realtime.service';
import { StudentWhiteboardRealtimeService } from '../../core/services/student-whiteboard-realtime.service';
import { WhiteboardViewContext } from '../../core/services/whiteboard-view-context';
import { WhiteboardSessionStatus } from '../../shared/models';
import { QueryPage } from '../../shared/models/query-page.models';
import { TeacherWhiteboardEditorComponent } from '../teacher/whiteboards/teacher-whiteboard-editor.component';
import { StudentWhiteboardViewerComponent } from '../student/whiteboards/student-whiteboard-viewer.component';
import { StudentWhiteboardRecordComponent } from '../student/whiteboards/student-whiteboard-record.component';
import { ClassChoice, EvaluationView } from './catalog-api';
import { TeacherScopeEvents } from '../../core/services/teacher-scope-events.service';
import { TeacherDialogDirective } from '../teacher-dashboard/teacher-dialog.directive';

interface BoardRow {
  id: number;
  name: string;
  status: WhiteboardSessionStatus;
  description?: string | null;
  participantCount?: number;
  createdAt?: string;
}

@Component({
  selector: 'app-institutional-whiteboards-scope',
  providers: [
    WhiteboardViewContext, TeacherWhiteboardService, StudentWhiteboardService,
    TeacherWhiteboardRealtimeService, StudentWhiteboardRealtimeService,
  ],
  imports: [FormsModule, DatePipe, TeacherDialogDirective,
    TeacherWhiteboardEditorComponent, StudentWhiteboardViewerComponent, StudentWhiteboardRecordComponent],
  templateUrl: './institutional-whiteboards-scope.component.html',
  styleUrls: ['./institutional-evaluations.scss', '../teacher-dashboard/teacher-workspace.scss'],
})
export class InstitutionalWhiteboardsScopeComponent extends EvaluationView implements OnInit {
  readonly scope = input.required<ClassChoice>();
  readonly teacher = input.required<boolean>();
  readonly boards = signal<QueryPage<BoardRow> | null>(null);
  readonly openBoard = signal<BoardRow | null>(null);
  readonly history = signal(false);
  readonly selected = computed(() => this.openBoard() ? [this.openBoard()!] : []);
  readonly creating = signal(false);
  readonly statusFilter = signal('');
  readonly filtered = computed(() => (this.boards()?.content ?? []).filter(board =>
    !this.statusFilter() || board.status === this.statusFilter(),
  ));
  readonly status: Record<WhiteboardSessionStatus, string> = {
    ACTIVE: 'Activa', PAUSED: 'Pausada', CLOSED: 'Finalizada',
  };
  title = '';
  description = '';
  private readonly context = inject(WhiteboardViewContext);
  private readonly teacherApi = inject(TeacherWhiteboardService);
  private readonly studentApi = inject(StudentWhiteboardService);
  private readonly realtime = inject(TeacherWhiteboardRealtimeService);
  private readonly events = inject(TeacherScopeEvents);
  private readonly lifetime = inject(DestroyRef);

  ngOnInit(): void {
    this.context.select(this.scope());
    // Antes de cambiar de colegio o sección se cierra la pizarra en vivo y su conexión STOMP.
    this.lifetime.onDestroy(this.institutionContext.registerCleanup(() => {
      this.openBoard.set(null);
      this.realtime.disconnect();
    }));
    if (this.teacher()) {
      this.realtime.accessLost.pipe(takeUntilDestroyed(this.lifetime)).subscribe(() => {
        const scope = this.scope();
        this.events.notify(scope.institutionId, scope.classId);
      });
    }
    this.load();
  }

  load(page = 0): void {
    const request = this.teacher() ? this.teacherApi.listSessions(page) :
      this.history() ? this.studentApi.listHistory(page) : this.studentApi.listActiveSessions(page);
    this.run<QueryPage<BoardRow>>(request, boards => this.boards.set(boards));
  }

  setHistory(history: boolean): void {
    this.history.set(history);
    this.boards.set(null);
    this.load();
  }

  create(): void {
    if (!this.title.trim() || this.busy()) return;
    this.run(this.teacherApi.createSession({ name: this.title.trim(), description: this.description.trim(), grade: '', section: '' }), board => {
      this.title = '';
      this.description = '';
      this.creating.set(false);
      this.openBoard.set(board);
    });
  }

  closeCreate(): void {
    if (this.busy()) return;
    if ((this.title || this.description) && !globalThis.confirm('¿Descartar los cambios de la nueva pizarra?')) return;
    this.creating.set(false);
    this.title = '';
    this.description = '';
    this.error.set('');
    this.retry.set(null);
  }

  togglePause(board: BoardRow): void {
    const action = board.status === 'ACTIVE' ? this.teacherApi.pauseSession(board.id) : this.teacherApi.resumeSession(board.id);
    this.run(action, updated => this.boards.update(page => page && ({
      ...page, content: page.content.map(item => item.id === updated.id ? updated : item),
    })));
  }

  back(): void {
    this.openBoard.set(null);
    this.boards.set(null);
    this.load();
  }

  openCapture(board: BoardRow): void {
    this.history.set(true);
    this.openBoard.set({ ...board, status: 'CLOSED' });
  }

  protected override clearRestricted(): void {
    this.boards.set(null);
    this.openBoard.set(null);
    this.creating.set(false);
    this.title = '';
    this.description = '';
  }
}
