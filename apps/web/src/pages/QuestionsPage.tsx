import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  Archive,
  Copy,
  Download,
  Eye,
  FileUp,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { CrudPage, type FormField } from '../components/CrudPage';
import { Input, Label, Select, Textarea } from '../components/ui/field';
import { Modal } from '../components/ui/modal';
import { DataTable, Pagination } from '../components/ui/table';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useOptions } from '../lib/options';

type Row = Record<string, unknown>;

const perm = {
  read: 'question:read',
  create: 'question:create',
  update: 'question:update',
  delete: 'question:delete',
};

const typeLabels: Record<string, string> = {
  multiple_choice: 'Pilihan ganda',
  multiple_response: 'Pilihan ganda kompleks',
  short_answer: 'Uraian singkat',
  matching: 'Mencocokkan',
};

const levelOptions = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((value) => ({ value, label: value }));
const typeOptions = Object.entries(typeLabels).map(([value, label]) => ({ value, label }));
const kindOptions = [
  { value: 'image', label: 'Gambar' },
  { value: 'audio', label: 'Audio' },
  { value: 'video', label: 'Video' },
  { value: 'document', label: 'Dokumen' },
];
const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const asArray = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.map((item) => String(item)) : []);

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Permintaan gagal.';
}

function BankTab() {
  const subjects = useOptions<Row>('/subjects', 'name');
  const fields: FormField[] = [
    { name: 'subjectId', label: 'Mata pelajaran', type: 'select', required: true, options: subjects },
    { name: 'name', label: 'Nama bank soal', required: true },
    { name: 'description', label: 'Deskripsi', type: 'textarea', fullWidth: true },
    {
      name: 'isActive',
      label: 'Status',
      type: 'select',
      defaultValue: 'true',
      options: [
        { value: 'true', label: 'Aktif' },
        { value: 'false', label: 'Nonaktif' },
      ],
    },
  ];
  return (
    <CrudPage<Row>
      title="Bank Soal"
      description="Kumpulkan butir soal per mata pelajaran. Setiap soal wajib terhubung ke TP."
      endpoint="/question-banks"
      entityLabel="bank soal"
      permissions={perm}
      columns={[
        { key: 'name', label: 'Nama bank' },
        { key: 'description', label: 'Deskripsi', render: (row) => <span className="line-clamp-1">{text(row.description)}</span> },
        { key: 'subjectId', label: 'Mapel', render: (row) => subjects.find((item) => item.value === row.subjectId)?.label ?? '-' },
        {
          key: 'isActive',
          label: 'Status',
          render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? 'Aktif' : 'Nonaktif'}</Badge>,
        },
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: values.isActive !== 'false' })}
    />
  );
}

interface OptionDraft {
  label: string;
  content: string;
  isCorrect: boolean;
  score: string;
  feedback: string;
}
interface PairDraft {
  leftContent: string;
  rightContent: string;
}
interface MediaDraft {
  kind: string;
  url: string;
  isPrimary: boolean;
}

interface EditorState {
  id?: string;
  bankId: string;
  tpId: string;
  indicatorId: string;
  subjectId: string;
  type: string;
  stem: string;
  stimulus: string;
  cognitiveLevel: string;
  difficultyPlanned: string;
  weight: string;
  tags: string;
  explanation: string;
  feedback: string;
  acceptedAnswers: string;
  changeNote: string;
  options: OptionDraft[];
  pairs: PairDraft[];
  media: MediaDraft[];
}

function emptyEditor(bankId = '', subjectId = ''): EditorState {
  return {
    bankId,
    subjectId,
    tpId: '',
    indicatorId: '',
    type: 'multiple_choice',
    stem: '',
    stimulus: '',
    cognitiveLevel: 'C2',
    difficultyPlanned: '',
    weight: '1',
    tags: '',
    explanation: '',
    feedback: '',
    acceptedAnswers: '',
    changeNote: '',
    options: ['A', 'B', 'C', 'D'].map((label) => ({ label, content: '', isCorrect: false, score: '', feedback: '' })),
    pairs: [
      { leftContent: '', rightContent: '' },
      { leftContent: '', rightContent: '' },
    ],
    media: [],
  };
}

function buildPayload(state: EditorState) {
  const options =
    state.type === 'multiple_choice' || state.type === 'multiple_response'
      ? state.options
          .filter((option) => option.content.trim())
          .map((option, index) => ({
            label: option.label || String.fromCharCode(65 + index),
            content: option.content,
            isCorrect: option.isCorrect,
            score: option.score === '' ? null : Number(option.score),
            feedback: option.feedback || null,
            orderIndex: index,
          }))
      : [];
  return {
    bankId: state.bankId,
    tpId: state.tpId,
    indicatorId: state.indicatorId || null,
    subjectId: state.subjectId,
    type: state.type,
    stem: state.stem,
    stimulus: state.stimulus || null,
    cognitiveLevel: state.cognitiveLevel,
    difficultyPlanned: state.difficultyPlanned || null,
    weight: Number(state.weight) || 1,
    tags: state.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    explanation: state.explanation || null,
    feedback: state.feedback || null,
    rubric:
      state.type === 'short_answer'
        ? {
            acceptedAnswers: state.acceptedAnswers.split('\n').map((answer) => answer.trim()).filter(Boolean),
            maxScore: 1,
          }
        : null,
    options,
    pairs:
      state.type === 'matching'
        ? state.pairs
            .filter((pair) => pair.leftContent.trim() && pair.rightContent.trim())
            .map((pair, index) => ({ ...pair, orderIndex: index }))
        : [],
    media: state.media.filter((media) => media.url.trim()).map((media) => ({ ...media })),
    changeNote: state.changeNote || undefined,
  };
}

function QuestionPreview({ question }: { question: Row }) {
  const options = asArray(question.options);
  const pairs = asArray(question.pairs);
  const media = asArray(question.media);
  return (
    <div className="space-y-4">
      {text(question.stimulus) ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Stimulus</p>
          <p className="whitespace-pre-wrap">{text(question.stimulus)}</p>
        </div>
      ) : null}
      <p className="font-semibold text-slate-900 dark:text-white">{text(question.stem)}</p>
      {options.length ? (
        <div className="space-y-2">
          {options.map((option) => (
            <div
              key={text(option.id) || text(option.label)}
              className={`flex gap-3 rounded-lg border px-3 py-2 text-sm ${
                option.isCorrect
                  ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <strong>{text(option.label)}.</strong>
              <span className="flex-1">{text(option.content)}</span>
              {option.isCorrect ? <Badge tone="success">Kunci</Badge> : null}
            </div>
          ))}
        </div>
      ) : null}
      {pairs.length ? (
        <div className="grid grid-cols-2 gap-2 text-sm">
          {pairs.map((pair, index) => (
            <div key={index} className="contents">
              <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">{text(pair.leftContent)}</div>
              <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">{text(pair.rightContent)}</div>
            </div>
          ))}
        </div>
      ) : null}
      {media.length ? (
        <div className="space-y-1 text-sm">
          {media.map((item, index) => (
            <a key={index} href={text(item.url)} target="_blank" rel="noreferrer" className="block text-brand-600 underline">
              {text(item.kind)}: {text(item.url)}
            </a>
          ))}
        </div>
      ) : null}
      {text(question.explanation) ? (
        <div className="rounded-lg bg-brand-50 p-3 text-sm dark:bg-brand-950">
          <strong>Pembahasan: </strong>
          {text(question.explanation)}
        </div>
      ) : null}
    </div>
  );
}

function QuestionTab() {
  const { can } = useAuth();
  const { toast } = useToast();
  const banks = useOptions<Row>('/question-banks', 'name');
  const tps = useOptions<Row>('/learning-objectives', 'code');
  const indicators = useOptions<Row>('/question-indicators', 'code');
  const subjects = useOptions<Row>('/subjects', 'name');
  const [bankSubjects, setBankSubjects] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState({ page: 1, perPage: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [bankId, setBankId] = useState('');
  const [type, setType] = useState('');
  const [archived, setArchived] = useState('false');
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<Row | null>(null);
  const [revisions, setRevisions] = useState<{ id: string; questionId: string } | null>(null);
  const [revisionRows, setRevisionRows] = useState<Row[]>([]);
  const [deleting, setDeleting] = useState<Row | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), perPage: '10', isArchived: archived });
      if (search) params.set('search', search);
      if (bankId) params.set('bankId', bankId);
      if (type) params.set('type', type);
      const data = await apiClient.get<{ items: Row[]; meta: typeof meta }>(`/questions?${params}`);
      setRows(data.items);
      setMeta(data.meta);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setLoading(false);
    }
  }, [page, archived, search, bankId, type, toast]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    let active = true;
    void apiClient
      .get<{ items: Row[] }>('/question-banks?perPage=200')
      .then((data) => {
        if (!active) return;
        setBankSubjects(
          Object.fromEntries(data.items.map((bank) => [text(bank.id), text(bank.subjectId)])),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => setPage(1), [search, bankId, type, archived]);

  const reload = () => setRefreshKey((key) => key + 1);

  const openCreate = () => {
    setEditor(emptyEditor(bankId, bankSubjects[bankId] ?? ''));
  };

  const openEdit = async (row: Row) => {
    try {
      const detail = await apiClient.get<Row>(`/questions/${text(row.id)}`);
      setEditor({
        id: text(detail.id),
        bankId: text(detail.bankId),
        tpId: text(detail.tpId),
        indicatorId: text(detail.indicatorId),
        subjectId: text(detail.subjectId),
        type: text(detail.type),
        stem: text(detail.stem),
        stimulus: text(detail.stimulus),
        cognitiveLevel: text(detail.cognitiveLevel),
        difficultyPlanned: text(detail.difficultyPlanned),
        weight: String(detail.weight ?? 1),
        tags: listOf(detail.tags).join(', '),
        explanation: text(detail.explanation),
        feedback: text(detail.feedback),
        acceptedAnswers: text((detail.rubric as Row | undefined)?.acceptedAnswers ? JSON.stringify((detail.rubric as Row).acceptedAnswers) : ''),
        changeNote: '',
        options: asArray(detail.options).length
          ? asArray(detail.options).map((option) => ({
              label: text(option.label),
              content: text(option.content),
              isCorrect: Boolean(option.isCorrect),
              score: option.score === null ? '' : String(option.score ?? ''),
              feedback: text(option.feedback),
            }))
          : emptyEditor().options,
        pairs: asArray(detail.pairs).length
          ? asArray(detail.pairs).map((pair) => ({ leftContent: text(pair.leftContent), rightContent: text(pair.rightContent) }))
          : emptyEditor().pairs,
        media: asArray(detail.media).map((item) => ({
          kind: text(item.kind),
          url: text(item.url),
          isPrimary: Boolean(item.isPrimary),
        })),
      });
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const save = async () => {
    if (!editor) return;
    setSaving(true);
    try {
      const payload = buildPayload(editor);
      const accepted = editor.acceptedAnswers
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((item) => item.trim().replace(/^"|"$/g, ''))
        .filter(Boolean);
      if (editor.type === 'short_answer') (payload.rubric as Row).acceptedAnswers = accepted;
      if (editor.id) await apiClient.patch(`/questions/${editor.id}`, payload);
      else await apiClient.post('/questions', payload);
      toast(editor.id ? 'Soal berhasil diperbarui.' : 'Soal berhasil dibuat.');
      setEditor(null);
      reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const simpleAction = async (row: Row, path: string, body?: unknown, message?: string) => {
    try {
      await apiClient.post(`/questions/${text(row.id)}/${path}`, body);
      if (message) toast(message);
      reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await apiClient.delete(`/questions/${text(deleting.id)}`);
      toast('Soal dihapus.');
      setDeleting(null);
      reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const openRevisions = async (row: Row) => {
    try {
      const items = await apiClient.get<Row[]>(`/questions/${text(row.id)}/revisions`);
      setRevisionRows(items);
      setRevisions({ id: text(row.id), questionId: text(row.id) });
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const restore = async (revisionId: string) => {
    if (!revisions) return;
    try {
      await apiClient.post(`/questions/${revisions.id}/revisions/${revisionId}/restore`);
      toast('Revisi berhasil dipulihkan sebagai versi baru.');
      setRevisions(null);
      reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Butir Soal</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Empat jenis soal dengan TP wajib, multimedia, revisi, duplikasi, dan arsip.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={reload}>
            <RefreshCw className="h-4 w-4" /> Muat ulang
          </Button>
          {can(perm.create) ? (
            <Button onClick={openCreate} disabled={banks.length === 0}>
              <Plus className="h-4 w-4" /> Tambah soal
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader
          title="Daftar butir soal"
          description={`${meta.total} soal tersimpan`}
          action={
            <div className="flex flex-wrap gap-2">
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari soal..." className="h-9 w-full sm:w-48" aria-label="Cari soal" />
              <Select value={bankId} onChange={(event) => setBankId(event.target.value)} className="h-9 w-full sm:w-44" aria-label="Filter bank soal">
                <option value="">Semua bank</option>
                {banks.map((bank) => (
                  <option key={bank.value} value={bank.value}>{bank.label}</option>
                ))}
              </Select>
              <Select value={type} onChange={(event) => setType(event.target.value)} className="h-9 w-full sm:w-44" aria-label="Filter jenis soal">
                <option value="">Semua jenis</option>
                {typeOptions.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </Select>
              <Select value={archived} onChange={(event) => setArchived(event.target.value)} className="h-9 w-full sm:w-32" aria-label="Filter arsip">
                <option value="false">Aktif</option>
                <option value="true">Arsip</option>
              </Select>
            </div>
          }
        />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable
            columns={[
              { key: 'stem', label: 'Soal', render: (row) => <span className="line-clamp-1 font-medium">{text(row.stem)}</span> },
              { key: 'type', label: 'Jenis', render: (row) => <Badge tone="info">{typeLabels[text(row.type)] ?? text(row.type)}</Badge> },
              { key: 'tpId', label: 'TP', render: (row) => tps.find((item) => item.value === row.tpId)?.label ?? '-' },
              { key: 'bankId', label: 'Bank', render: (row) => banks.find((item) => item.value === row.bankId)?.label ?? '-' },
              { key: 'cognitiveLevel', label: 'Level', render: (row) => <Badge>{text(row.cognitiveLevel)}</Badge> },
              { key: 'version', label: 'Versi', render: (row) => `v${text(row.version)}` },
              {
                key: 'flags',
                label: 'Status',
                render: (row) => (
                  <div className="flex gap-1">
                    {row.isFavorite ? <Star className="h-4 w-4 fill-amber-400 text-amber-500" /> : null}
                    {row.isArchived ? <Badge tone="warning">Arsip</Badge> : null}
                  </div>
                ),
              },
            ]}
            rows={rows}
            rowKey={(row) => text(row.id)}
            loading={loading}
            actions={(row) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" title="Pratinjau" onClick={() => setPreview(row)}><Eye className="h-4 w-4" /></Button>
                {can(perm.update) ? (
                  <>
                    <Button variant="ghost" size="icon" title="Ubah" onClick={() => void openEdit(row)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" title="Riwayat revisi" onClick={() => void openRevisions(row)}><History className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" title="Favorit" onClick={() => void simpleAction(row, 'favorite')}><Star className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" title={row.isArchived ? 'Keluarkan dari arsip' : 'Arsipkan'} onClick={() => void simpleAction(row, 'archive', { isArchived: !row.isArchived })}><Archive className="h-4 w-4" /></Button>
                  </>
                ) : null}
                {can(perm.create) ? (
                  <Button variant="ghost" size="icon" title="Duplikat" onClick={() => void simpleAction(row, 'duplicate', undefined, 'Soal berhasil diduplikat.')}><Copy className="h-4 w-4" /></Button>
                ) : null}
                {can(perm.delete) ? (
                  <Button variant="ghost" size="icon" title="Hapus" onClick={() => setDeleting(row)}><Trash2 className="h-4 w-4 text-rose-500" /></Button>
                ) : null}
              </div>
            )}
          />
        </div>
        <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPageChange={setPage} />
      </Card>

      <Modal
        open={Boolean(editor)}
        size="lg"
        title={editor?.id ? 'Ubah soal' : 'Tambah soal'}
        description="TP wajib dipilih. Kunci jawaban dan rubrik disesuaikan dengan jenis soal."
        onClose={() => setEditor(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditor(null)} disabled={saving}>Batal</Button>
            <Button onClick={() => void save()} loading={saving}>Simpan soal</Button>
          </>
        }
      >
        {editor ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="q-bank" required>Bank soal</Label>
                <Select id="q-bank" value={editor.bankId} onChange={(event) => {
                  const bankId = event.target.value;
                  setEditor({ ...editor, bankId, subjectId: bankSubjects[bankId] ?? editor.subjectId });
                }}>
                  <option value="">— Pilih —</option>
                  {banks.map((bank) => <option key={bank.value} value={bank.value}>{bank.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="q-mapel" required>Mata pelajaran</Label>
                <Select id="q-mapel" value={editor.subjectId} onChange={(event) => setEditor({ ...editor, subjectId: event.target.value })}>
                  <option value="">— Pilih —</option>
                  {subjects.map((subject) => <option key={subject.value} value={subject.value}>{subject.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="q-tp" required>Tujuan Pembelajaran</Label>
                <Select id="q-tp" value={editor.tpId} onChange={(event) => setEditor({ ...editor, tpId: event.target.value })}>
                  <option value="">— Pilih —</option>
                  {tps.map((tp) => <option key={tp.value} value={tp.value}>{tp.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="q-indicator">Indikator</Label>
                <Select id="q-indicator" value={editor.indicatorId} onChange={(event) => setEditor({ ...editor, indicatorId: event.target.value })}>
                  <option value="">— Tidak ada —</option>
                  {indicators.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="q-type" required>Jenis soal</Label>
                <Select id="q-type" value={editor.type} onChange={(event) => setEditor({ ...editor, type: event.target.value })}>
                  {typeOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="q-level" required>Level kognitif</Label>
                <Select id="q-level" value={editor.cognitiveLevel} onChange={(event) => setEditor({ ...editor, cognitiveLevel: event.target.value })}>
                  {levelOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="q-stimulus">Stimulus</Label>
              <Textarea id="q-stimulus" value={editor.stimulus} onChange={(event) => setEditor({ ...editor, stimulus: event.target.value })} placeholder="Teks/bacaan bersama untuk soal" />
            </div>
            <div>
              <Label htmlFor="q-stem" required>Pertanyaan</Label>
              <Textarea id="q-stem" value={editor.stem} onChange={(event) => setEditor({ ...editor, stem: event.target.value })} />
            </div>

            {(editor.type === 'multiple_choice' || editor.type === 'multiple_response') ? (
              <div className="space-y-2">
                <Label>Pilihan jawaban (centang kunci)</Label>
                {editor.options.map((option, index) => (
                  <div key={index} className="grid grid-cols-[48px_1fr_auto] items-center gap-2">
                    <Input value={option.label} onChange={(event) => {
                      const options = [...editor.options];
                      options[index] = { ...option, label: event.target.value };
                      setEditor({ ...editor, options });
                    }} aria-label={`Label opsi ${index + 1}`} />
                    <Input value={option.content} onChange={(event) => {
                      const options = [...editor.options];
                      options[index] = { ...option, content: event.target.value };
                      setEditor({ ...editor, options });
                    }} placeholder={`Opsi ${option.label}`} aria-label={`Isi opsi ${index + 1}`} />
                    <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={option.isCorrect}
                        onChange={(event) => {
                          const options = [...editor.options];
                          options[index] = { ...option, isCorrect: event.target.checked };
                          setEditor({ ...editor, options });
                        }}
                      />
                      Kunci
                    </label>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setEditor({ ...editor, options: [...editor.options, { label: String.fromCharCode(65 + editor.options.length), content: '', isCorrect: false, score: '', feedback: '' }] })}>
                  <Plus className="h-3 w-3" /> Tambah opsi
                </Button>
              </div>
            ) : null}

            {editor.type === 'matching' ? (
              <div className="space-y-2">
                <Label>Pasangan</Label>
                {editor.pairs.map((pair, index) => (
                  <div key={index} className="grid grid-cols-2 gap-2">
                    <Input value={pair.leftContent} onChange={(event) => {
                      const pairs = [...editor.pairs];
                      pairs[index] = { ...pair, leftContent: event.target.value };
                      setEditor({ ...editor, pairs });
                    }} placeholder="Kiri" aria-label={`Pasangan kiri ${index + 1}`} />
                    <Input value={pair.rightContent} onChange={(event) => {
                      const pairs = [...editor.pairs];
                      pairs[index] = { ...pair, rightContent: event.target.value };
                      setEditor({ ...editor, pairs });
                    }} placeholder="Kanan" aria-label={`Pasangan kanan ${index + 1}`} />
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setEditor({ ...editor, pairs: [...editor.pairs, { leftContent: '', rightContent: '' }] })}>
                  <Plus className="h-3 w-3" /> Tambah pasangan
                </Button>
              </div>
            ) : null}

            {editor.type === 'short_answer' ? (
              <div>
                <Label htmlFor="q-answers">Jawaban accepted (satu per baris)</Label>
                <Textarea id="q-answers" value={editor.acceptedAnswers} onChange={(event) => setEditor({ ...editor, acceptedAnswers: event.target.value })} placeholder={'5\nlima'} />
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="q-weight">Bobot</Label>
                <Input id="q-weight" type="number" min="0" value={editor.weight} onChange={(event) => setEditor({ ...editor, weight: event.target.value })} />
              </div>
              <div>
                <Label htmlFor="q-difficulty">Tingkat kesukaran rencana</Label>
                <Select id="q-difficulty" value={editor.difficultyPlanned} onChange={(event) => setEditor({ ...editor, difficultyPlanned: event.target.value })}>
                  <option value="">— Pilih —</option>
                  <option value="mudah">Mudah</option>
                  <option value="sedang">Sedang</option>
                  <option value="sukar">Sukar</option>
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="q-tags">Tag (pisahkan dengan koma)</Label>
              <Input id="q-tags" value={editor.tags} onChange={(event) => setEditor({ ...editor, tags: event.target.value })} />
            </div>

            <div className="space-y-2">
              <Label>Media (gambar/audio/video)</Label>
              {editor.media.map((media, index) => (
                <div key={index} className="grid grid-cols-[120px_1fr_auto] items-center gap-2">
                  <Select value={media.kind} onChange={(event) => {
                    const items = [...editor.media];
                    items[index] = { ...media, kind: event.target.value };
                    setEditor({ ...editor, media: items });
                  }} aria-label={`Jenis media ${index + 1}`}>
                    {kindOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </Select>
                  <Input value={media.url} onChange={(event) => {
                    const items = [...editor.media];
                    items[index] = { ...media, url: event.target.value };
                    setEditor({ ...editor, media: items });
                  }} placeholder="URL atau path media" aria-label={`URL media ${index + 1}`} />
                  <Button variant="ghost" size="icon" onClick={() => setEditor({ ...editor, media: editor.media.filter((_, i) => i !== index) })} aria-label="Hapus media">
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </Button>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={() => setEditor({ ...editor, media: [...editor.media, { kind: 'image', url: '', isPrimary: editor.media.length === 0 }] })}>
                <Plus className="h-3 w-3" /> Tambah media
              </Button>
            </div>

            <div>
              <Label htmlFor="q-explanation">Pembahasan</Label>
              <Textarea id="q-explanation" value={editor.explanation} onChange={(event) => setEditor({ ...editor, explanation: event.target.value })} />
            </div>
            <div>
              <Label htmlFor="q-note">Catatan perubahan</Label>
              <Input id="q-note" value={editor.changeNote} onChange={(event) => setEditor({ ...editor, changeNote: event.target.value })} placeholder="Misal: memperbaiki kunci jawaban" />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={Boolean(preview)} size="lg" title="Pratinjau soal" onClose={() => setPreview(null)}>
        {preview ? <QuestionPreview question={preview} /> : null}
      </Modal>

      <Modal open={Boolean(revisions)} title="Riwayat revisi" description="Pulihkan revisi akan membuat versi baru tanpa menghapus riwayat." onClose={() => setRevisions(null)}>
        <div className="space-y-2">
          {revisionRows.map((revision) => (
            <div key={text(revision.id)} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
              <div>
                <p className="font-semibold">Versi {text(revision.revisionNumber)}</p>
                <p className="text-xs text-slate-500">{text(revision.changeNote)} · {new Date(text(revision.createdAt)).toLocaleString('id-ID')}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void restore(text(revision.id))}>
                <RotateCcw className="h-3 w-3" /> Pulihkan
              </Button>
            </div>
          ))}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus soal"
        message="Soal akan disembunyikan (soft delete) dan tindakan dicatat dalam audit log."
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

interface DocxItem {
  type: string;
  stem: string;
  cognitiveLevel: string;
  weight: number;
  options?: Array<{ label: string; content: string; isCorrect: boolean; orderIndex: number }>;
  rubric?: { acceptedAnswers: string[]; maxScore: number };
  explanation?: string;
  warnings: string[];
}

function DocxTab() {
  const { toast } = useToast();
  const banks = useOptions<Row>('/question-banks', 'name');
  const tps = useOptions<Row>('/learning-objectives', 'code');
  const [filename, setFilename] = useState('');
  const [items, setItems] = useState<DocxItem[]>([]);
  const [bankId, setBankId] = useState('');
  const [tpId, setTpId] = useState('');
  const [bankSubjects, setBankSubjects] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    void apiClient
      .get<{ items: Row[] }>('/question-banks?perPage=200')
      .then((data) => {
        if (active) setBankSubjects(Object.fromEntries(data.items.map((bank) => [text(bank.id), text(bank.subjectId)])));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setWorking(true);
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
        reader.readAsDataURL(file);
      });
      const result = await apiClient.post<{ filename: string; items: DocxItem[] }>('/questions/import/docx', {
        filename: file.name,
        contentBase64,
      });
      setFilename(result.filename);
      setItems(result.items);
      if (result.items.length === 0) toast('Tidak ada soal yang terdeteksi pada DOCX.', 'error');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWorking(false);
    }
  };

  const commit = async () => {
    if (!bankId || !tpId || items.length === 0) {
      toast('Pilih bank soal dan TP terlebih dahulu.', 'error');
      return;
    }
    const subjectId = bankSubjects[bankId];
    if (!subjectId) {
      toast('Bank soal tidak memiliki mata pelajaran.', 'error');
      return;
    }
    setWorking(true);
    try {
      const result = await apiClient.post<{ created: number }>('/questions/import/docx/commit', {
        bankId,
        tpId,
        subjectId,
        cognitiveLevel: 'C2',
        items: items.map((item) => ({ ...item, warnings: item.warnings ?? [] })),
      });
      toast(`${result.created} soal berhasil disimpan setelah persetujuan.`);
      setItems([]);
      setFilename('');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWorking(false);
    }
  };

  const updateItem = (index: number, patch: Partial<DocxItem>) => {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  return (
    <Card>
      <CardHeader title="Impor DOCX dengan persetujuan guru" description="Teks diparsing menjadi draft. Guru mengoreksi kunci sebelum menyimpan." />
      <CardBody className="space-y-4">
        <Input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void upload(event)} aria-label="Berkas DOCX" />
        {filename ? <p className="text-sm text-slate-500">Berkas: {filename} · {items.length} draft terdeteksi</p> : null}
        {items.length ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="docx-bank" required>Bank soal tujuan</Label>
                <Select id="docx-bank" value={bankId} onChange={(event) => setBankId(event.target.value)}>
                  <option value="">— Pilih —</option>
                  {banks.map((bank) => <option key={bank.value} value={bank.value}>{bank.label}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="docx-tp" required>TP untuk semua soal</Label>
                <Select id="docx-tp" value={tpId} onChange={(event) => setTpId(event.target.value)}>
                  <option value="">— Pilih —</option>
                  {tps.map((tp) => <option key={tp.value} value={tp.value}>{tp.label}</option>)}
                </Select>
              </div>
            </div>
            <div className="space-y-3">
              {items.map((item, index) => (
                <div key={index} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm">Soal {index + 1}</strong>
                    <Select value={item.type} onChange={(event) => updateItem(index, { type: event.target.value })} className="h-8 w-48 text-xs" aria-label={`Jenis soal ${index + 1}`}>
                      {typeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </Select>
                  </div>
                  <Textarea value={item.stem} onChange={(event) => updateItem(index, { stem: event.target.value })} aria-label={`Pertanyaan ${index + 1}`} />
                  {item.options?.length ? (
                    <div className="space-y-1">
                      {item.options.map((option, optionIndex) => (
                        <div key={optionIndex} className="flex items-center gap-2 text-sm">
                          <Badge>{option.label}</Badge>
                          <Input value={option.content} onChange={(event) => {
                            const options = [...(item.options ?? [])];
                            options[optionIndex] = { ...option, content: event.target.value };
                            updateItem(index, { options });
                          }} aria-label={`Opsi ${option.label}`} />
                          <label className="flex items-center gap-1 text-xs">
                            <input type="checkbox" checked={option.isCorrect} onChange={(event) => {
                              const options = [...(item.options ?? [])];
                              options[optionIndex] = { ...option, isCorrect: event.target.checked };
                              updateItem(index, { options });
                            }} /> Kunci
                          </label>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {item.type === 'short_answer' ? (
                    <Input
                      value={(item.rubric?.acceptedAnswers ?? []).join(', ')}
                      onChange={(event) => updateItem(index, {
                        rubric: { acceptedAnswers: event.target.value.split(',').map((value) => value.trim()).filter(Boolean), maxScore: 1 },
                      })}
                      placeholder="Jawaban accepted, pisahkan dengan koma"
                      aria-label={`Jawaban ${index + 1}`}
                    />
                  ) : null}
                  {item.warnings.length ? (
                    <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      {item.warnings.join(' · ')}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            <Button onClick={() => void commit()} loading={working}>
              <FileUp className="h-4 w-4" /> Setujui & simpan {items.length} soal
            </Button>
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}

function TransferTab() {
  const { toast } = useToast();
  const [importText, setImportText] = useState('');
  const [working, setWorking] = useState(false);

  const download = async () => {
    try {
      const data = await apiClient.get<Row>('/questions/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ais-soal-${Date.now()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast(`${text(data.count)} soal diekspor.`);
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setWorking(true);
    try {
      setImportText(await file.text());
      toast('Berkas siap. Periksa isi lalu klik Impor.');
    } catch {
      toast('Gagal membaca berkas.', 'error');
    } finally {
      setWorking(false);
    }
  };

  const commit = async () => {
    setWorking(true);
    try {
      const parsed = JSON.parse(importText) as { items?: unknown[] };
      if (!Array.isArray(parsed.items) || parsed.items.length === 0) throw new Error('Berkas tidak memiliki items[].');
      const result = await apiClient.post<{ created: number }>('/questions/import', { items: parsed.items });
      toast(`${result.created} soal berhasil diimpor.`);
      setImportText('');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWorking(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Ekspor & impor JSON" description="Pindahkan bank soal antar sekolah/server. Format: ais-question-export-v1." />
      <CardBody className="space-y-4">
        <Button variant="outline" onClick={() => void download()}><Download className="h-4 w-4" /> Unduh semua soal</Button>
        <div className="space-y-2">
          <Label htmlFor="import-json">Berkas ekspor atau tempel JSON berisi items[]</Label>
          <Input id="import-json" type="file" accept=".json,application/json" onChange={(event) => void upload(event)} />
          <Textarea value={importText} onChange={(event) => setImportText(event.target.value)} placeholder='{"format":"ais-question-export-v1","items":[...]}' className="min-h-40 font-mono text-xs" />
          <Button onClick={() => void commit()} loading={working} disabled={!importText.trim()}>
            <FileUp className="h-4 w-4" /> Impor soal
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

export function QuestionsPage() {
  const [tab, setTab] = useState<'banks' | 'questions' | 'docx' | 'transfer'>('banks');
  const tabs = useMemo(
    () => [
      { key: 'banks', label: 'Bank Soal' },
      { key: 'questions', label: 'Butir Soal' },
      { key: 'docx', label: 'Impor DOCX' },
      { key: 'transfer', label: 'Ekspor / Impor' },
    ] as const,
    [],
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Bank Soal</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Kelola bank, butir soal, multimedia, revisi, dan perpindahan data soal.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <Button key={item.key} variant={tab === item.key ? 'primary' : 'outline'} onClick={() => setTab(item.key)}>
            {item.label}
          </Button>
        ))}
      </div>
      {tab === 'banks' ? <BankTab /> : null}
      {tab === 'questions' ? <QuestionTab /> : null}
      {tab === 'docx' ? <DocxTab /> : null}
      {tab === 'transfer' ? <TransferTab /> : null}
    </div>
  );
}
