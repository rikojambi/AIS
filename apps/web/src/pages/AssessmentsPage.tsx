import { useCallback, useEffect, useState } from 'react';
import { Flag, Pencil, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { Input, Label, Select, Textarea } from '../components/ui/field';
import { Modal } from '../components/ui/modal';
import { DataTable, Pagination } from '../components/ui/table';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useOptions } from '../lib/options';

type Row = Record<string, unknown>;
type Tab = 'blueprint' | 'questions' | 'participants' | 'results' | 'events';

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const asArray = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const asRecord = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
const formMonitoring = (form: Row): Row => asRecord(asRecord(form.settings).monitoring);

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Permintaan gagal.';
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toLocalInput(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function formatDate(value: unknown): string {
  if (!value) return '-';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

const modeOptions = [
  'diagnostic',
  'formative',
  'summative',
  'midterm',
  'final',
  'practice',
  'remedial',
  'enrichment',
  'pretest',
  'posttest',
].map((value) => ({ value, label: value }));

const levelOptions = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((value) => ({ value, label: value }));
const difficultyOptions = [
  { value: '', label: 'Semua tingkat' },
  { value: 'mudah', label: 'Mudah' },
  { value: 'sedang', label: 'Sedang' },
  { value: 'sukar', label: 'Sukar' },
];
const statusOptions = ['invited', 'ready', 'in_progress', 'finished', 'absent', 'excused'].map((value) => ({
  value,
  label: value,
}));

function defaultForm(subjectId: string): Record<string, unknown> {
  return {
    subjectId,
    name: '',
    mode: 'formative',
    description: '',
    durationMinutes: 60,
    startAt: '',
    endAt: '',
    kktp: 75,
    weight: 1,
    shuffleQuestions: false,
    shuffleOptions: false,
    fullscreenRequired: false,
    resultPolicy: 'after_finish',
  };
}

export function AssessmentsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const subjects = useOptions<Row>('/subjects', 'name');
  const years = useOptions<Row>('/academic-years', 'name');
  const semesters = useOptions<Row>('/semesters', 'name');
  const classes = useOptions<Row>('/classes', 'name');
  const students = useOptions<Row>('/students', 'fullName');
  const objectives = useOptions<Row>('/learning-objectives', 'code');
  const [allQuestions, setAllQuestions] = useState<Row[]>([]);

  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState({ page: 1, perPage: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<Row | null>(null);
  const [blueprints, setBlueprints] = useState<Row[]>([]);
  const [questions, setQuestions] = useState<Row[]>([]);
  const [participants, setParticipants] = useState<Row[]>([]);
  const [results, setResults] = useState<Row[]>([]);
  const [events, setEvents] = useState<Row[]>([]);
  const [tab, setTab] = useState<Tab>('blueprint');
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>(() => defaultForm(''));

  const [blueprintOpen, setBlueprintOpen] = useState(false);
  const [editingBlueprint, setEditingBlueprint] = useState<Row | null>(null);
  const [blueprintForm, setBlueprintForm] = useState<Record<string, unknown>>({});
  const [generateLabel, setGenerateLabel] = useState('A');
  const [generatePoints, setGeneratePoints] = useState('1');
  const [manualQuestionId, setManualQuestionId] = useState('');
  const [manualPoints, setManualPoints] = useState('1');
  const [manualLabel, setManualLabel] = useState('A');
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [scoreTarget, setScoreTarget] = useState<Row | null>(null);
  const [scoreForm, setScoreForm] = useState<Record<string, unknown>>({ score: '1', questionId: '', note: '' });

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), perPage: '10' });
    if (search) params.set('search', search);
    void apiClient
      .get<{ items: Row[]; meta: typeof meta }>(`/assessments?${params.toString()}`)
      .then((data) => {
        if (!active) return;
        setRows(data.items);
        setMeta(data.meta);
        setSelectedId((current) => (current && data.items.some((row) => row.id === current) ? current : (data.items[0]?.id as string) ?? ''));
      })
      .catch((error) => toast(messageOf(error), 'error'));
    return () => {
      active = false;
    };
  }, [page, reloadKey, search, toast]);

  useEffect(() => {
    let active = true;
    void apiClient
      .get<{ items: Row[] }>('/questions?page=1&perPage=200')
      .then((data) => {
        if (active) setAllQuestions(data.items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setBlueprints([]);
      setQuestions([]);
      setParticipants([]);
      setResults([]);
      setEvents([]);
      return;
    }
    let active = true;
    void Promise.all([
      apiClient.get<Row>(`/assessments/${selectedId}`),
      apiClient.get<Row[]>(`/assessments/${selectedId}/questions`),
      apiClient.get<Row[]>(`/assessments/${selectedId}/participants`),
      apiClient.get<Row[]>(`/assessments/${selectedId}/results`),
      apiClient.get<Row[]>(`/assessments/${selectedId}/events`),
    ])
      .then(([info, questionRows, participantRows, resultRows, eventRows]) => {
        if (!active) return;
        setDetail(info);
        setBlueprints(asArray(info.blueprints));
        setQuestions(questionRows);
        setParticipants(participantRows);
        setResults(resultRows);
        setEvents(eventRows);
      })
      .catch((error) => toast(messageOf(error), 'error'));
    return () => {
      active = false;
    };
  }, [selectedId, reloadKey, toast]);

  const run = useCallback(
    async (action: () => Promise<unknown>, success: string) => {
      setBusy(true);
      try {
        await action();
        toast(success);
        refresh();
      } catch (error) {
        toast(messageOf(error), 'error');
      } finally {
        setBusy(false);
      }
    },
    [refresh, toast],
  );

  const openForm = (row: Row | null) => {
    setEditing(row);
    setForm(
      row
        ? {
            ...row,
            startAt: toLocalInput(row.startAt),
            endAt: toLocalInput(row.endAt),
          }
        : defaultForm(subjects[0]?.value ?? ''),
    );
    setFormOpen(true);
  };

  const updateMonitoring = (key: string, value: unknown) => {
    setForm((current) => ({
      ...current,
      settings: {
        ...asRecord(current.settings),
        monitoring: { ...formMonitoring(current), [key]: value },
      },
    }));
  };

  const submitForm = async () => {
    const payload = {
      subjectId: text(form.subjectId),
      name: text(form.name),
      mode: text(form.mode),
      description: text(form.description) || null,
      durationMinutes: Number(form.durationMinutes),
      startAt: toIso(form.startAt),
      endAt: toIso(form.endAt),
      kktp: Number(form.kktp),
      weight: Number(form.weight),
      shuffleQuestions: Boolean(form.shuffleQuestions),
      shuffleOptions: Boolean(form.shuffleOptions),
      fullscreenRequired: Boolean(form.fullscreenRequired),
      resultPolicy: text(form.resultPolicy),
      settings: {
        ...asRecord(form.settings),
        monitoring: {
          warnOnTabSwitch: formMonitoring(form).warnOnTabSwitch !== false,
          blockCopyPaste: formMonitoring(form).blockCopyPaste !== false,
          kioskMode: Boolean(formMonitoring(form).kioskMode),
          sebKey: text(formMonitoring(form).sebKey) || null,
        },
      },
    };
    await run(
      () =>
        editing
          ? apiClient.patch(`/assessments/${editing.id}`, payload)
          : apiClient.post('/assessments', payload),
      editing ? 'Asesmen diperbarui.' : 'Asesmen dibuat.',
    );
    setFormOpen(false);
  };

  const openBlueprintForm = (row: Row | null) => {
    setEditingBlueprint(row);
    setBlueprintForm(
      row
        ? { ...row }
        : { tpId: objectives[0]?.value ?? '', cognitiveLevel: 'C2', difficulty: '', targetCount: 1, note: '' },
    );
    setBlueprintOpen(true);
  };

  const submitBlueprint = async () => {
    const payload = {
      tpId: text(blueprintForm.tpId) || null,
      cognitiveLevel: text(blueprintForm.cognitiveLevel) || null,
      difficulty: text(blueprintForm.difficulty) || null,
      targetCount: Number(blueprintForm.targetCount),
      note: text(blueprintForm.note) || null,
    };
    await run(
      () =>
        editingBlueprint
          ? apiClient.patch(`/assessments/${selectedId}/blueprints/${editingBlueprint.id}`, payload)
          : apiClient.post(`/assessments/${selectedId}/blueprints`, payload),
      editingBlueprint ? 'Blueprint diperbarui.' : 'Blueprint ditambahkan.',
    );
    setBlueprintOpen(false);
  };

  const addManualQuestion = async () => {
    if (!manualQuestionId) {
      toast('Pilih soal terlebih dahulu.', 'error');
      return;
    }
    await run(
      () =>
        apiClient.post(`/assessments/${selectedId}/questions`, {
          replace: false,
          items: [{ questionId: manualQuestionId, points: Number(manualPoints), packageLabel: manualLabel }],
        }),
      'Soal ditambahkan ke asesmen.',
    );
  };

  const openScoreForm = (row: Row) => {
    setScoreTarget(row);
    setScoreForm({
      questionId: questions[0]?.questionId ?? '',
      score: String(questions[0]?.points ?? 1),
      note: '',
    });
  };

  const submitScore = async () => {
    if (!scoreTarget) return;
    await run(
      () =>
        apiClient.post(`/assessment-participants/${scoreTarget.participantId}/manual-score`, {
          questionId: text(scoreForm.questionId),
          score: Number(scoreForm.score),
          note: text(scoreForm.note) || null,
        }),
      'Nilai manual tersimpan.',
    );
    setScoreTarget(null);
  };

  const canUpdate = can('assessment:update');
  const canCreate = can('assessment:create');
  const canDelete = can('assessment:delete');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Asesmen & Ujian"
          description="Susun kisi-kisi, jadwalkan peserta, dan pantau hasil ujian."
          action={
            canCreate ? (
              <Button size="sm" onClick={() => openForm(null)}>
                <Plus className="h-4 w-4" /> Asesmen baru
              </Button>
            ) : undefined
          }
        />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label="Cari asesmen"
              placeholder="Cari nama asesmen..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="max-w-xs"
            />
            <Button variant="outline" size="icon" aria-label="Muat ulang" onClick={refresh}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
          <DataTable<Row>
            columns={[
              { key: 'name', label: 'Asesmen' },
              { key: 'subjectName', label: 'Mapel' },
              { key: 'mode', label: 'Mode' },
              { key: 'durationMinutes', label: 'Durasi', render: (row) => `${text(row.durationMinutes)} menit` },
              { key: 'startAt', label: 'Jadwal', render: (row) => formatDate(row.startAt) },
              {
                key: 'isPublished',
                label: 'Status',
                render: (row) => (
                  <Badge tone={row.isPublished ? 'success' : 'neutral'}>{row.isPublished ? 'Terbit' : 'Draft'}</Badge>
                ),
              },
              {
                key: 'counts',
                label: 'Isi',
                render: (row) => `${text(row.questionCount)} soal · ${text(row.participantCount)} peserta`,
              },
            ]}
            rows={rows}
            rowKey={(row) => text(row.id)}
            emptyMessage="Belum ada asesmen."
            actions={(row) => (
              <div className="flex justify-end gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedId(text(row.id));
                    setTab('blueprint');
                  }}
                >
                  Kelola
                </Button>
                {canUpdate ? (
                  <Button size="sm" variant="ghost" aria-label="Ubah asesmen" onClick={() => openForm(row)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                ) : null}
                {canDelete ? (
                  <Button size="sm" variant="ghost" aria-label="Hapus asesmen" onClick={() => setDeleteTarget(row)}>
                    <Trash2 className="h-4 w-4 text-rose-600" />
                  </Button>
                ) : null}
              </div>
            )}
          />
          <Pagination
            page={meta.page}
            totalPages={meta.totalPages}
            total={meta.total}
            onPageChange={setPage}
          />
        </CardBody>
      </Card>

      {detail ? (
        <Card>
          <CardHeader
            title={text(detail.name)}
            description={`KKTP ${text(detail.kktp)}% · ${text(detail.durationMinutes)} menit · ${text(detail.resultPolicy)}`}
            action={
              <div className="flex flex-wrap gap-2">
                {canUpdate ? (
                  <Button
                    size="sm"
                    variant={detail.isPublished ? 'outline' : 'primary'}
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => apiClient.post(`/assessments/${selectedId}/publish`, { isPublished: !detail.isPublished }),
                        detail.isPublished ? 'Asesmen ditarik.' : 'Asesmen diterbitkan.',
                      )
                    }
                  >
                    {detail.isPublished ? 'Tarik publish' : 'Terbitkan'}
                  </Button>
                ) : null}
              </div>
            }
          />
          <CardBody>
            <div className="mb-4 flex flex-wrap gap-2">
              {(
                [
                  ['blueprint', 'Kisi-kisi'],
                  ['questions', 'Soal'],
                  ['participants', 'Peserta'],
                  ['results', 'Hasil'],
                  ['events', 'Event'],
                ] as Array<[Tab, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTab(value)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                    tab === value
                      ? 'bg-brand-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'blueprint' ? (
              <div className="space-y-4">
                {canUpdate ? (
                  <Button size="sm" onClick={() => openBlueprintForm(null)}>
                    <Plus className="h-4 w-4" /> Tambah kisi-kisi
                  </Button>
                ) : null}
                <DataTable<Row>
                  columns={[
                    { key: 'tpId', label: 'TP', render: (row) => objectives.find((item) => item.value === row.tpId)?.label ?? '-' },
                    { key: 'cognitiveLevel', label: 'Level' },
                    { key: 'difficulty', label: 'Kesukaran', render: (row) => text(row.difficulty) || '-' },
                    { key: 'targetCount', label: 'Target' },
                    { key: 'note', label: 'Catatan', render: (row) => text(row.note) || '-' },
                  ]}
                  rows={blueprints}
                  rowKey={(row) => text(row.id)}
                  emptyMessage="Belum ada kisi-kisi."
                  actions={(row) =>
                    canUpdate ? (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" aria-label="Ubah kisi-kisi" onClick={() => openBlueprintForm(row)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Hapus kisi-kisi"
                          onClick={() =>
                            void run(
                              () => apiClient.delete(`/assessments/${selectedId}/blueprints/${row.id}`),
                              'Kisi-kisi dihapus.',
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
              </div>
            ) : null}

            {tab === 'questions' ? (
              <div className="space-y-5">
                {canUpdate ? (
                  <div className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-4 dark:border-slate-800">
                    <div>
                      <Label> Paket</Label>
                      <Input value={generateLabel} onChange={(event) => setGenerateLabel(event.target.value)} />
                    </div>
                    <div>
                      <Label> Poin per soal</Label>
                      <Input type="number" min="0" value={generatePoints} onChange={(event) => setGeneratePoints(event.target.value)} />
                    </div>
                    <div className="flex items-end">
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () =>
                              apiClient.post(`/assessments/${selectedId}/generate`, {
                                packageLabel: generateLabel || 'A',
                                pointsPerQuestion: Number(generatePoints),
                                replace: true,
                              }),
                            'Soal dibuat otomatis dari kisi-kisi.',
                          )
                        }
                      >
                        Generate dari kisi-kisi
                      </Button>
                    </div>
                    <div className="flex items-end">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => apiClient.post(`/assessments/${selectedId}/publish`, { isPublished: true }),
                            'Asesmen siap dipakai.',
                          )
                        }
                      >
                        Tandai siap
                      </Button>
                    </div>
                  </div>
                ) : null}
                {canUpdate ? (
                  <div className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-4 dark:border-slate-800">
                    <div className="md:col-span-2">
                      <Label> Pilih soal dari bank</Label>
                      <Select value={manualQuestionId} onChange={(event) => setManualQuestionId(event.target.value)}>
                        <option value="">Pilih soal...</option>
                        {allQuestions.map((question) => (
                          <option key={text(question.id)} value={text(question.id)}>
                            {text(question.stem).slice(0, 80)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label> Poin</Label>
                      <Input type="number" min="0" value={manualPoints} onChange={(event) => setManualPoints(event.target.value)} />
                    </div>
                    <div className="flex items-end gap-2">
                      <Input className="w-20" value={manualLabel} onChange={(event) => setManualLabel(event.target.value)} aria-label="Label paket" />
                      <Button size="sm" disabled={busy} onClick={() => void addManualQuestion()}>
                        <Plus className="h-4 w-4" /> Tambah
                      </Button>
                    </div>
                  </div>
                ) : null}
                <DataTable<Row>
                  columns={[
                    { key: 'orderIndex', label: 'No' },
                    { key: 'stem', label: 'Soal', render: (row) => text(asRecord(row.question).stem).slice(0, 100) },
                    { key: 'packageLabel', label: 'Paket' },
                    { key: 'points', label: 'Poin' },
                    { key: 'type', label: 'Jenis', render: (row) => text(asRecord(row.question).type) || '-' },
                  ]}
                  rows={questions}
                  rowKey={(row) => text(row.id)}
                  emptyMessage="Belum ada soal dalam asesmen ini."
                  actions={(row) =>
                    canUpdate ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Hapus soal"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => apiClient.delete(`/assessments/${selectedId}/questions/${row.questionId}`),
                            'Soal dihapus dari asesmen.',
                          )
                        }
                      >
                        <Trash2 className="h-4 w-4 text-rose-600" />
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : null}

            {tab === 'participants' ? (
              <div className="space-y-5">
                {canUpdate ? (
                  <div className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-3 dark:border-slate-800">
                    <div>
                      <Label> Tambah dari kelas</Label>
                      <div className="flex gap-2">
                        <Select value={classId} onChange={(event) => setClassId(event.target.value)}>
                          <option value="">Pilih kelas...</option>
                          {classes.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="sm"
                          disabled={busy || !classId}
                          onClick={() =>
                            void run(
                              async () => {
                                const result = await apiClient.post<{ added: number }>(`/assessments/${selectedId}/participants`, {
                                  classIds: [classId],
                                });
                                setClassId('');
                                return result;
                              },
                              'Peserta dari kelas ditambahkan.',
                            )
                          }
                        >
                          <Users className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div className="md:col-span-2">
                      <Label> Tambah siswa per orang</Label>
                      <div className="flex gap-2">
                        <Select value={studentId} onChange={(event) => setStudentId(event.target.value)}>
                          <option value="">Pilih siswa...</option>
                          {students.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="sm"
                          disabled={busy || !studentId}
                          onClick={() =>
                            void run(
                              async () => {
                                const result = await apiClient.post<{ added: number }>(`/assessments/${selectedId}/participants`, {
                                  studentIds: [studentId],
                                });
                                setStudentId('');
                                return result;
                              },
                              'Siswa ditambahkan sebagai peserta.',
                            )
                          }
                        >
                          <Plus className="h-4 w-4" /> Tambah
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : null}
                <DataTable<Row>
                  columns={[
                    { key: 'studentName', label: 'Siswa' },
                    { key: 'nisn', label: 'NISN' },
                    { key: 'className', label: 'Kelas', render: (row) => text(row.className) || '-' },
                    { key: 'status', label: 'Status' },
                    { key: 'attemptCount', label: 'Percobaan' },
                    { key: 'finishedAt', label: 'Selesai', render: (row) => formatDate(row.finishedAt) },
                  ]}
                  rows={participants}
                  rowKey={(row) => text(row.id)}
                  emptyMessage="Belum ada peserta."
                  actions={(row) =>
                    canUpdate ? (
                      <div className="flex items-center justify-end gap-2">
                        <Select
                          aria-label="Ubah status peserta"
                          className="h-8 w-32 py-0 text-xs"
                          value={text(row.status)}
                          onChange={(event) =>
                            void run(
                              () => apiClient.patch(`/assessment-participants/${row.id}`, { status: event.target.value }),
                              'Status peserta diperbarui.',
                            )
                          }
                        >
                          {statusOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Hapus peserta"
                          onClick={() =>
                            void run(
                              () => apiClient.delete(`/assessment-participants/${row.id}`),
                              'Peserta dihapus.',
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
              </div>
            ) : null}

            {tab === 'results' ? (
              <div className="space-y-5">
                {canUpdate ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || results.length === 0}
                    onClick={() =>
                      void run(
                        () =>
                          apiClient.post(`/assessments/${selectedId}/results/publish`, {
                            published: !results.some((row) => row.publishedAt),
                          }),
                        'Status publikasi hasil diperbarui.',
                      )
                    }
                  >
                    {results.some((row) => row.publishedAt) ? 'Sembunyikan hasil' : 'Publikasikan hasil'}
                  </Button>
                ) : null}
                <DataTable<Row>
                  columns={[
                    { key: 'studentName', label: 'Siswa' },
                    { key: 'totalScore', label: 'Nilai', render: (row) => `${text(row.totalScore)} / ${text(row.maxScore)}` },
                    { key: 'percentage', label: 'Persentase', render: (row) => `${text(row.percentage)}%` },
                    {
                      key: 'passed',
                      label: 'Status',
                      render: (row) => <Badge tone={row.passed ? 'success' : 'warning'}>{row.passed ? 'Lulus' : 'Belum lulus'}</Badge>,
                    },
                    {
                      key: 'published',
                      label: 'Publikasi',
                      render: (row) => (row.publishedAt ? <Badge tone="info">Terbit</Badge> : <Badge>Tersembunyi</Badge>),
                    },
                    { key: 'computedAt', label: 'Dihitung', render: (row) => formatDate(row.computedAt) },
                  ]}
                  rows={results}
                  rowKey={(row) => text(row.id)}
                  emptyMessage="Belum ada hasil. Siswa perlu menyelesaikan ujian terlebih dahulu."
                  actions={(row) =>
                    canUpdate && questions.length ? (
                      <Button size="sm" variant="ghost" onClick={() => openScoreForm(row)}>
                        <Flag className="h-4 w-4" /> Koreksi
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : null}

            {tab === 'events' ? (
              <DataTable<Row>
                columns={[
                  { key: 'eventType', label: 'Event' },
                  { key: 'sessionId', label: 'Sesi', render: (row) => text(row.sessionId).slice(0, 8) },
                  { key: 'payload', label: 'Detail', render: (row) => JSON.stringify(row.payload ?? {}) },
                  { key: 'createdAt', label: 'Waktu', render: (row) => formatDate(row.createdAt) },
                ]}
                rows={events}
                rowKey={(row) => text(row.id)}
                emptyMessage="Belum ada aktivitas ujian."
              />
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      <Modal
        open={formOpen}
        title={editing ? 'Ubah asesmen' : 'Asesmen baru'}
        description="Jadwal, aturan ujian, dan kebijakan hasil."
        onClose={() => setFormOpen(false)}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Batal</Button>
            <Button disabled={busy} onClick={() => void submitForm()}>Simpan</Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label required>Nama asesmen</Label>
            <Input value={text(form.name)} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </div>
          <div>
            <Label required>Mata pelajaran</Label>
            <Select value={text(form.subjectId)} onChange={(event) => setForm({ ...form, subjectId: event.target.value })}>
              {subjects.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Mode</Label>
            <Select value={text(form.mode)} onChange={(event) => setForm({ ...form, mode: event.target.value })}>
              {modeOptions.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Tahun pelajaran</Label>
            <Select value={text(form.academicYearId ?? '')} onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}>
              <option value="">-</option>
              {years.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Semester</Label>
            <Select value={text(form.semesterId ?? '')} onChange={(event) => setForm({ ...form, semesterId: event.target.value })}>
              <option value="">-</option>
              {semesters.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Durasi (menit)</Label>
            <Input type="number" min="1" value={text(form.durationMinutes)} onChange={(event) => setForm({ ...form, durationMinutes: event.target.value })} />
          </div>
          <div>
            <Label>KKTP (%)</Label>
            <Input type="number" min="0" max="100" value={text(form.kktp)} onChange={(event) => setForm({ ...form, kktp: event.target.value })} />
          </div>
          <div>
            <Label>Mulai</Label>
            <Input type="datetime-local" value={text(form.startAt)} onChange={(event) => setForm({ ...form, startAt: event.target.value })} />
          </div>
          <div>
            <Label>Selesai</Label>
            <Input type="datetime-local" value={text(form.endAt)} onChange={(event) => setForm({ ...form, endAt: event.target.value })} />
          </div>
          <div>
            <Label>Bobot</Label>
            <Input type="number" min="0" value={text(form.weight)} onChange={(event) => setForm({ ...form, weight: event.target.value })} />
          </div>
          <div>
            <Label>Kebijakan hasil</Label>
            <Select value={text(form.resultPolicy)} onChange={(event) => setForm({ ...form, resultPolicy: event.target.value })}>
              <option value="after_finish">Setelah selesai</option>
              <option value="immediate">Langsung</option>
              <option value="manual">Manual</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label>Deskripsi</Label>
            <Textarea value={text(form.description)} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(form.shuffleQuestions)} onChange={(event) => setForm({ ...form, shuffleQuestions: event.target.checked })} />
            Acak urutan soal
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(form.shuffleOptions)} onChange={(event) => setForm({ ...form, shuffleOptions: event.target.checked })} />
            Acak opsi jawaban
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(form.fullscreenRequired)} onChange={(event) => setForm({ ...form, fullscreenRequired: event.target.checked })} />
            Wajib layar penuh
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={formMonitoring(form).warnOnTabSwitch !== false}
              onChange={(event) => updateMonitoring('warnOnTabSwitch', event.target.checked)}
            />
            Peringatkan perpindahan tab
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={formMonitoring(form).blockCopyPaste !== false}
              onChange={(event) => updateMonitoring('blockCopyPaste', event.target.checked)}
            />
            Blokir salin/tempel
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(formMonitoring(form).kioskMode)}
              onChange={(event) => updateMonitoring('kioskMode', event.target.checked)}
            />
            Mode kiosk / SEB (wajib kunci)
          </label>
          <div className="sm:col-span-2">
            <Label>Kunci kiosk / SEB</Label>
            <Input
              value={text(formMonitoring(form).sebKey)}
              onChange={(event) => updateMonitoring('sebKey', event.target.value)}
              placeholder="Kunci yang diberikan kepada pengawas"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={blueprintOpen}
        title={editingBlueprint ? 'Ubah kisi-kisi' : 'Kisi-kisi baru'}
        onClose={() => setBlueprintOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setBlueprintOpen(false)}>Batal</Button>
            <Button disabled={busy} onClick={() => void submitBlueprint()}>Simpan</Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label>Tujuan Pembelajaran</Label>
            <Select value={text(blueprintForm.tpId)} onChange={(event) => setBlueprintForm({ ...blueprintForm, tpId: event.target.value })}>
              <option value="">Semua TP</option>
              {objectives.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Level kognitif</Label>
            <Select value={text(blueprintForm.cognitiveLevel)} onChange={(event) => setBlueprintForm({ ...blueprintForm, cognitiveLevel: event.target.value })}>
              <option value="">Semua level</option>
              {levelOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Tingkat kesukaran</Label>
            <Select value={text(blueprintForm.difficulty)} onChange={(event) => setBlueprintForm({ ...blueprintForm, difficulty: event.target.value })}>
              {difficultyOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Jumlah target soal</Label>
            <Input type="number" min="1" value={text(blueprintForm.targetCount)} onChange={(event) => setBlueprintForm({ ...blueprintForm, targetCount: event.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <Label>Catatan</Label>
            <Textarea value={text(blueprintForm.note)} onChange={(event) => setBlueprintForm({ ...blueprintForm, note: event.target.value })} />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(scoreTarget)}
        title="Koreksi manual"
        description="Nilai ini menggantikan nilai otomatis untuk butir yang dipilih."
        onClose={() => setScoreTarget(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setScoreTarget(null)}>Batal</Button>
            <Button disabled={busy} onClick={() => void submitScore()}>Simpan nilai</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label>Soal</Label>
            <Select value={text(scoreForm.questionId)} onChange={(event) => setScoreForm({ ...scoreForm, questionId: event.target.value })}>
              {questions.map((item) => (
                <option key={text(item.questionId)} value={text(item.questionId)}>
                  {text(asRecord(item.question).stem || item.questionId).slice(0, 80)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Nilai</Label>
            <Input type="number" min="0" value={text(scoreForm.score)} onChange={(event) => setScoreForm({ ...scoreForm, score: event.target.value })} />
          </div>
          <div>
            <Label>Catatan</Label>
            <Textarea value={text(scoreForm.note)} onChange={(event) => setScoreForm({ ...scoreForm, note: event.target.value })} />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus asesmen"
        message={`Asesmen "${text(deleteTarget?.name)}" akan dihapus beserta data terkait. Tindakan ini tidak dapat dibatalkan.`}
        loading={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void run(() => apiClient.delete(`/assessments/${target.id}`), 'Asesmen dihapus.');
        }}
      />

      {busy ? (
        <div className="fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs text-white shadow-lg">
          <RefreshCw className="h-3 w-3 animate-spin" /> Memproses...
        </div>
      ) : null}
    </div>
  );
}
