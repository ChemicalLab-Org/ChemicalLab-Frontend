import { Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { InstitutionContextService } from './institution-context.service';
import { StudentScopeService } from './student-scope.service';
import { WhiteboardViewContext, studentBoardContext } from './whiteboard-view-context';

describe('studentBoardContext', () => {
  function create(studentMode: boolean, parent?: WhiteboardViewContext) {
    const section = signal<{ institutionId: number; classId: number } | null>({ institutionId: 4, classId: 8 });
    TestBed.configureTestingModule({
      providers: [
        { provide: StudentScopeService, useValue: { studentMode } },
        { provide: InstitutionContextService, useValue: { section } },
        ...(parent ? [{ provide: WhiteboardViewContext, useValue: parent }] : []),
      ],
    });
    const child = Injector.create({
      providers: [{ provide: WhiteboardViewContext, useFactory: studentBoardContext, deps: [] }],
      parent: TestBed.inject(Injector),
    });
    return { context: child.get(WhiteboardViewContext, null), section };
  }

  it('follows the active section of the student panel', () => {
    const { context, section } = create(true);
    expect(context?.path).toBe('/institutions/4/classes/8/whiteboards/v1');
    section.set({ institutionId: 4, classId: 12 });
    expect(context?.connectHeader(3, 'student')).toBe('4/12/3/student');
  });

  it('keeps the scope chosen by an enclosing view and the legacy routes outside the panel', () => {
    const parent = new WhiteboardViewContext();
    parent.select({ institutionId: 1, classId: 2 });
    expect(create(true, parent).context).toBe(parent);
    TestBed.resetTestingModule();
    expect(create(false).context).toBeNull();
  });
});
