import { CodeXml, Download, FileUp, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadBlob } from '@/shared/download';
import { useDebouncedValue } from '@/shared/hooks';
import type { AppState, Snippet } from '@/shared/types';
import { CopyButton, EmptyState, ErrorMessage, Stat, ToolHeader } from '@/shared/ui';
import { useLocalized } from '@/shared/i18n';

interface Props { state: AppState; setState: (updater: (state: AppState) => AppState) => void; }
const emptyForm = { title: '', language: 'typescript', tags: '', content: '' };
type SortMode = 'updated' | 'title' | 'language';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_COUNT = 5_000;
const CONFIRM_DELETE_MS = 5_000;

const isValidSnippet = (item: unknown): item is Snippet => {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return typeof candidate.id === 'string' && typeof candidate.title === 'string'
    && typeof candidate.content === 'string' && typeof candidate.language === 'string'
    && Array.isArray(candidate.tags) && candidate.tags.every((tag) => typeof tag === 'string')
    && Number.isFinite(candidate.createdAt) && Number.isFinite(candidate.updatedAt);
};

export function SnippetsTool({ state, setState }: Props) {
  const l = useLocalized();
  const [query, setQuery] = useState(''); const [sort, setSort] = useState<SortMode>('updated'); const [editing, setEditing] = useState<string | null>(null); const [form, setForm] = useState(emptyForm); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [confirmDelete, setConfirmDelete] = useState<string | null>(null); const fileRef = useRef<HTMLInputElement>(null); const confirmTimer = useRef<number | null>(null);
  useEffect(() => () => { if (confirmTimer.current !== null) window.clearTimeout(confirmTimer.current); }, []);
  const debouncedQuery = useDebouncedValue(query, 200);
  const haystacks = useMemo(() => new Map(state.snippets.map((item) => [item.id, `${item.title} ${item.language} ${item.tags.join(' ')} ${item.content}`.toLowerCase()])), [state.snippets]);
  const filtered = useMemo(() => state.snippets.filter((item) => (haystacks.get(item.id) ?? '').includes(debouncedQuery.trim().toLowerCase())).sort((left, right) => sort === 'title' ? left.title.localeCompare(right.title) : sort === 'language' ? left.language.localeCompare(right.language) || left.title.localeCompare(right.title) : right.updatedAt - left.updatedAt), [debouncedQuery, haystacks, sort, state.snippets]);
  const reset = () => { setEditing(null); setForm(emptyForm); setError(''); };
  const save = () => {
    if (!form.title.trim() || !form.content.trim()) { setError(l('El título y el contenido son obligatorios.', 'Title and content are required.')); return; }
    const now = Date.now(); const existing = state.snippets.find((item) => item.id === editing);
    const snippet: Snippet = { id: existing?.id ?? crypto.randomUUID(), title: form.title.trim(), content: form.content, language: form.language.trim() || 'text', tags: [...new Set(form.tags.split(',').map((tag) => tag.trim()).filter(Boolean))], createdAt: existing?.createdAt ?? now, updatedAt: now };
    setState((current) => ({ ...current, snippets: existing ? current.snippets.map((item) => item.id === existing.id ? snippet : item) : [snippet, ...current.snippets] })); setNotice(existing ? l('Snippet actualizado.', 'Snippet updated.') : l('Snippet creado.', 'Snippet created.')); reset();
  };
  const edit = (item: Snippet) => { setEditing(item.id); setForm({ title: item.title, language: item.language, tags: item.tags.join(', '), content: item.content }); setError(''); };
  // Borrado en dos pasos sin `confirm()` nativo: el primer clic arma el botón
  // ("¿Confirmar borrado?") durante ~5 s; el segundo ejecuta el borrado.
  const remove = (id: string) => {
    if (confirmDelete !== id) {
      setConfirmDelete(id);
      if (confirmTimer.current !== null) window.clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(() => setConfirmDelete(null), CONFIRM_DELETE_MS);
      return;
    }
    if (confirmTimer.current !== null) window.clearTimeout(confirmTimer.current);
    setConfirmDelete(null);
    setState((current) => ({ ...current, snippets: current.snippets.filter((item) => item.id !== id) }));
  };
  const exportData = () => {
    downloadBlob(new Blob([JSON.stringify({ version: 1, snippets: state.snippets }, null, 2)], { type: 'application/json' }), 'dev-toolbox-snippets.json');
  };
  // Importación parcial: conserva el subconjunto válido e informa cuántas
  // entradas se omitieron; distingue tamaño, forma y límite de cantidad.
  const importData = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) { setNotice(''); setError(l('El archivo supera el límite de 5 MiB.', 'The file exceeds the 5 MiB limit.')); return; }
      const parsed = JSON.parse(await file.text()) as { snippets?: unknown };
      if (!parsed || !Array.isArray(parsed.snippets)) { setNotice(''); setError(l('El archivo no contiene una exportación válida de snippets.', 'The file does not contain a valid snippets export.')); return; }
      if (parsed.snippets.length > MAX_IMPORT_COUNT) { setNotice(''); setError(l('El archivo supera el máximo de 5.000 snippets.', 'The file exceeds the 5,000 snippet maximum.')); return; }
      const valid = parsed.snippets.filter(isValidSnippet);
      const skipped = parsed.snippets.length - valid.length;
      if (!valid.length) { setNotice(''); setError(l('El archivo no contiene snippets válidos.', 'The file contains no valid snippets.')); return; }
      setState((current) => ({ ...current, snippets: [...valid, ...current.snippets.filter((item) => !valid.some((next) => next.id === item.id))] }));
      setError('');
      setNotice(skipped > 0
        ? l(`${valid.length} importados, ${skipped} omitidos (entradas inválidas).`, `${valid.length} imported, ${skipped} skipped (invalid entries).`)
        : l(`${valid.length} snippets importados.`, `${valid.length} snippets imported.`));
    } catch {
      setNotice('');
      setError(l('El archivo no contiene una exportación válida de snippets.', 'The file does not contain a valid snippets export.'));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return <>
    <ToolHeader title={l('Fragmentos', 'Snippets')} description={l('Fragmentos reutilizables guardados únicamente en este navegador.', 'Reusable snippets saved only in this browser.')} actions={<div className="flex gap-2"><input ref={fileRef} className="hidden" type="file" accept="application/json" onChange={(event) => void importData(event.target.files?.[0])}/><button className="btn-secondary" onClick={() => fileRef.current?.click()}><FileUp size={16}/>{l('Importar', 'Import')}</button><button className="btn-secondary" onClick={exportData} disabled={!state.snippets.length}><Download size={16}/>{l('Exportar', 'Export')}</button></div>} />
    <p className="mb-4 text-xs text-slate-500">{l('La exportación es JSON sin cifrar.', 'Export is unencrypted JSON.')}</p>
    <div className="mb-4 grid grid-cols-2 gap-2"><Stat label={l('Guardados', 'Saved')} value={state.snippets.length}/><Stat label={l('Lenguajes', 'Languages')} value={new Set(state.snippets.map((item) => item.language.toLowerCase())).size}/></div>{notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}
    <div className="grid gap-5 xl:grid-cols-[minmax(280px,0.8fr)_1.2fr]"><section className="card h-fit p-4"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold">{editing ? l('Editar snippet', 'Edit snippet') : l('Nuevo snippet', 'New snippet')}</h2>{editing && <button className="icon-btn" onClick={reset} aria-label={l('Cancelar edición', 'Cancel editing')}><X size={17}/></button>}</div><div className="space-y-3"><input className="field" aria-label={l('Título', 'Title')} placeholder={l('Título', 'Title')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })}/><div className="grid grid-cols-2 gap-3"><input className="field" aria-label={l('Lenguaje', 'Language')} placeholder={l('Lenguaje', 'Language')} value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })}/><input className="field" aria-label={l('Etiquetas', 'Tags')} placeholder={l('Tags, separados', 'Comma-separated tags')} value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })}/></div><textarea className="textarea min-h-52" aria-label={l('Contenido', 'Content')} spellCheck={false} placeholder={l('Código o texto…', 'Code or text…')} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })}/>{error && <ErrorMessage message={error}/>}<button className="btn-primary w-full" onClick={save}>{editing ? <Pencil size={16}/> : <Plus size={16}/>}{editing ? l('Guardar cambios', 'Save changes') : l('Crear snippet', 'Create snippet')}</button></div></section>
      <section><div className="mb-4 flex gap-2"><div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-3 text-slate-400" size={17}/><input className="field pl-10" aria-label={l('Buscar snippets', 'Search snippets')} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={l('Buscar por nombre, lenguaje, tag o contenido…', 'Search by name, language, tag, or content…')}/></div><select className="field w-auto" value={sort} onChange={(event) => setSort(event.target.value as SortMode)} aria-label={l('Ordenar snippets', 'Sort snippets')}><option value="updated">{l('Más recientes', 'Recently updated')}</option><option value="title">{l('Por título', 'By title')}</option><option value="language">{l('Por lenguaje', 'By language')}</option></select></div><div className="space-y-3">{filtered.map((item) => <article className="card p-4" key={item.id}><div className="mb-3 flex items-start justify-between gap-3"><div><h3 className="font-bold">{item.title}</h3><div className="mt-1 flex flex-wrap gap-1"><span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-100">{item.language}</span>{item.tags.map((tag, tagIndex) => <span key={`${tag}-${tagIndex}`} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-slate-800">#{tag}</span>)}</div></div><div className="flex"><button className="icon-btn" onClick={() => edit(item)} aria-label={`${l('Editar', 'Edit')} ${item.title}`} title={`${l('Editar', 'Edit')} ${item.title}`}><Pencil size={16}/></button><button className={confirmDelete === item.id ? 'icon-btn border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300' : 'icon-btn hover:text-red-600'} onClick={() => remove(item.id)} aria-label={confirmDelete === item.id ? l('Confirmar borrado', 'Confirm deletion') : `${l('Eliminar', 'Delete')} ${item.title}`} title={confirmDelete === item.id ? l('Confirmar borrado', 'Confirm deletion') : `${l('Eliminar', 'Delete')} ${item.title}`}>{confirmDelete === item.id ? l('¿Confirmar borrado?', 'Confirm delete?') : <Trash2 size={16}/>}</button></div></div><pre className="code-output max-h-44 whitespace-pre-wrap">{item.content}</pre><div className="mt-3 flex items-center justify-between gap-2"><span className="text-[11px] text-slate-400">{new Date(item.updatedAt).toLocaleString()}</span><CopyButton value={item.content}/></div></article>)}{!filtered.length && <EmptyState icon={CodeXml} title={query ? l('Sin resultados', 'No results') : l('Aún no hay snippets', 'No snippets yet')} description={query ? l('Prueba con otro nombre, lenguaje, tag o contenido.', 'Try another name, language, tag, or content.') : l('Crea el primero con el formulario.', 'Create the first one with the form.')}/>}</div></section></div>
  </>;
}
