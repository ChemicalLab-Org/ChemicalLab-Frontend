import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { AgreementDocument, AgreementsService, AgreementText } from '../../core/services/agreements.service';
import { FAMILY_NOTICE_CODE, PRIVACY_NOTICE_CODE } from './agreement-codes';
import { AgreementReadingComponent } from './agreement-reading.component';
import { AuthService } from '../../core/services/auth.service';

interface ReadingState {
  loading?: boolean;
  error?: string;
  documents?: AgreementDocument[];
  text?: AgreementText;
}

const loading: ReadingState = { loading: true };

@Component({
  imports: [RouterLink, AgreementReadingComponent],
  template: `
    <div class="document-shell">
      <header class="document-nav">
        <a class="document-brand" routerLink="/auth/login" aria-label="ChemicalLab, inicio de sesión">
          <span class="document-brand__icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6L5 18a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-9V3M8 15h8" /></svg></span>
          <span>ChemicalLab<small>Laboratorio digital</small></span>
        </a>
        <a class="document-back" [routerLink]="publicDocument ? '/auth/login' : '/administracion-institucional'">{{ publicDocument ? 'Volver al acceso' : 'Volver a administración' }} <span aria-hidden="true">↗</span></a>
      </header>
      <main class="document-page">
        <header class="document-intro">
          <span class="document-eyebrow">{{ publicDocument ? 'Información para nuestra comunidad' : 'Documento de tu institución' }}</span>
          <h1>{{ state().text?.document?.title ?? heading }}</h1>
          @if (!state().text) { <p>Consulta las condiciones de uso y conoce cómo se trata tu información en ChemicalLab.</p> }
        </header>
        @if (related; as other) {
          <a class="document-related" [routerLink]="other.link">
            <span><strong>{{ other.title }}</strong><small>{{ other.hint }}</small></span>
            <span aria-hidden="true">→</span>
          </a>
        }
        @if (state().loading) { <p class="document-notice" role="status">Cargando documento…</p> }
        @if (state().error; as error) { <p class="document-notice" role="alert">{{ error }}</p> }
        @if (state().text; as text) {
          <article class="document-paper" aria-label="Texto del documento"><app-agreement-reading [text]="text" /></article>
          @if (text.document.kind === 'NOTICE' && auth.isAuthenticated()) {
            <a class="document-index" routerLink="/mi-cuenta/autorizaciones">Consultar mis autorizaciones opcionales <span aria-hidden="true">→</span></a>
          }
          @if (publicDocument) { <a class="document-index" routerLink="/acuerdos">Ver todos los documentos de uso y privacidad <span aria-hidden="true">→</span></a> }
        }
        @if (state().documents; as documents) {
          @if (documents.length === 0) { <p class="document-notice">{{ kind ? 'Este documento aún no está publicado.' : 'Todavía no hay documentos publicados.' }}</p> }
          <div class="document-grid">
            @for (document of documents; track document.id) {
              <a class="document-card" [routerLink]="['/acuerdos', document.id]">
                <span class="document-card__icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6" /></svg></span>
                <span class="document-card__kind">{{ document.kind === 'NOTICE' ? 'Privacidad' : 'Condiciones de uso' }}</span>
                <h2>{{ document.title }}</h2>
                <p>{{ document.kind === 'NOTICE' ? 'Cómo se utiliza y protege tu información.' : 'Las condiciones para utilizar nuestros servicios.' }}</p>
                <span class="document-card__action">Leer documento <span aria-hidden="true">→</span></span>
              </a>
            }
          </div>
        }
      </main>
      <footer class="document-footer"><span>© 2026 ChemicalLab</span><a routerLink="/soporte">¿Necesitas ayuda?</a></footer>
    </div>
  `,
  styleUrl: './agreements.scss',
})
export class AgreementDocumentsComponent {
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly agreements = inject(AgreementsService);
  protected readonly publicDocument = this.route.snapshot.data['private'] !== true;
  protected readonly kind = this.route.snapshot.data['kind'] as 'TERMS' | 'NOTICE' | undefined;
  /** En `/privacidad` y `/familias` cada ruta muestra un solo aviso, identificado por el código de su serie. */
  private readonly code = this.route.snapshot.data['code'] as string | undefined;
  protected readonly heading = this.code === FAMILY_NOTICE_CODE ? 'Información y autorizaciones para familias'
    : this.kind === 'NOTICE' ? 'Aviso de privacidad' : this.kind === 'TERMS' ? 'Términos de uso' : 'Términos y privacidad';
  protected readonly related = this.code === PRIVACY_NOTICE_CODE
    ? { link: '/familias', title: 'Información y autorizaciones para familias', hint: 'Qué información reciben las familias y qué autorizaciones se les piden.' }
    : this.code === FAMILY_NOTICE_CODE
      ? { link: '/privacidad', title: 'Aviso de privacidad de ChemicalLab', hint: 'Cómo se usan y protegen los datos de toda la comunidad.' }
      : null;
  protected readonly state = toSignal(this.route.paramMap.pipe(switchMap((params) => {
    const id = params.get('id');
    let request: Observable<ReadingState>;
    if (id !== null) request = this.agreements.text(Number(id), this.publicDocument).pipe(map(text => ({ text })));
    else request = this.agreements.documents().pipe(switchMap(documents => {
      const filtered = this.select(documents);
      return this.kind && filtered.length === 1
        ? this.agreements.text(filtered[0].id, true).pipe(map(text => ({ text })))
        : of<ReadingState>({ documents: filtered });
    }));
    return request.pipe(
      startWith(loading),
      catchError(() => of<ReadingState>({ error: 'No pudimos abrir el documento. Intenta acceder de nuevo en unos momentos.' })),
    );
  })), { initialValue: loading });

  /**
   * Con código de serie: el aviso exacto; si el catálogo no lo trae, en `/privacidad` los avisos que no sean el
   * familiar. Sin código, todos los de ese tipo.
   */
  private select(documents: AgreementDocument[]): AgreementDocument[] {
    const ofKind = this.kind ? documents.filter(document => document.kind === this.kind) : documents;
    if (!this.code) return ofKind;
    const exact = ofKind.filter(document => document.code === this.code);
    if (exact.length || this.code === FAMILY_NOTICE_CODE) return exact;
    return ofKind.filter(document => document.code !== FAMILY_NOTICE_CODE);
  }
}
