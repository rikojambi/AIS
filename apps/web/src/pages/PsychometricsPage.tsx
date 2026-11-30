import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, CheckCircle2, FileCheck2, Loader2, RefreshCw, Target } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Input, Label, Select, Textarea } from '../components/ui/field';
import { Modal } from '../components/ui/modal';
import { DataTable } from '../components/ui/table';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/utils';

type Row = Record<string, unknown>;
const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const num = (value: unknown) => Number(value ?? 0);

interface AssessmentOption {
  id: string;
  name: string;
  mode: string;
  subjectName: string;
}

interface AnalysisResult {
  assessment: { id: string; name: string; subjectName: string };
  sampleSize: number;
  itemCount: number;
  coefficient: number;
  interpretation: string;
  items: Row[];
}

interface Rubric {
  id: string;
  assessmentId: string | null;
  questionId: string | null;
  questionStem: string | null;
  name: string;
  criteria: unknown;
  levels: unknown;
  maxScore: number;
}

interface Hots {
  total: number;
  distribution: Array<{ level: string; count: number }>;
  hotsCount: number;
  hotsPercentage: number;
  authenticCount: number;
  issues: Array<{ questionId: string; stem: string; reasons: string[] }>;
  recommendation: string;
}

interface RubricDraft {
  id?: string;
  name: string;
  maxScore: string;
  criteria: string;
  levels: string;
  questionId: string;
}

const emptyDraft: RubricDraft = {
  name: '',
  maxScore: '100',
  criteria: '[\n  { "code": "K1", "description": "Ketepatan konsep", "weight": 40 }\n]',
  levels: '[\n  { "score": 4, "label": "Sangat baik", "description": "Memenuhi semua kriteria" },\n  { "score": 1, "label": "Perlu bimbingan", "description": "Belum memenuhi kriteria" }\n]',
  questionId: '',
};

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Permintaan gagal.';
}

function parseJson(value: string): unknown[] {
  const parsed = JSON.parse(value) as unknown;
  if (!Array.isArray(parsed) || !parsed.length) throw new Error('Harus berupa array JSON dengan minimal satu entri.');
  return parsed;
}

export function PsychometricsPage() {
  const { user, can } = useAuth();
  const { toast } = useToast();
  const isTeacher = Boolean(user?.roles.some((role) => role === 'teacher' || role === 'school_admin' || role === 'super_admin'));
  const [assessments, setAssessments] = useState<AssessmentOption[]>([]);
  const [assessmentId, setAssessmentId] = useState('');
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [items, setItems] = useState<Row[]>([]);
  const [reliability, setReliability] = useState<Row[]>([]);
  const [hots, setHots] = useState<Hots | null>(null);
  const [authentic, setAuthentic] = useState<{ rubrics: Row[]; manualScores: Row[] }>({ rubrics: [], manualScores: [] });
  const [rubrics, setRubrics] = useState<Rubric[]>([]);
  const [remedial, setRemedial] = useState<Row[]>([]);
  const [questions, setQuestions] = useState<Array<{ id: string; stem: string }>>([]);
  const [draft, setDraft] = useState<RubricDraft>(emptyDraft);
  const [draftOpen, setDraftOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suffix = useCallback(() => (assessmentId ? `?assessmentId=${assessmentId}` : ''), [assessmentId]);

  const loadDetails = useCallback(async () => {
    if (!assessmentId) return;
    setLoading(true);
    setError(null);
    const query = suffix();
    try {
      const [itemRows, reliabilityRows, hotsData, authenticData, rubricRows, remedialRows] = await Promise.all([
        apiClient.get<Row[]>(`/psychometrics/items${query}`),
        apiClient.get<Row[]>(`/psychometrics/reliability${query}`),
        apiClient.get<Hots>(`/psychometrics/hots${query}`),
        apiClient.get<{ rubrics: Row[]; manualScores: Row[] }>(`/psychometrics/authentic${query}`),
        apiClient.get<Rubric[]>(`/psychometrics/rubrics${query}`),
        apiClient.get<Row[]>(`/psychometrics/remedial${query}`),
      ]);
      setItems(itemRows);
      setQuestions(
        itemRows.map((row) => ({ id: str(row.questionId), stem: str(row.stem) })).filter((row) => row.id),
      );
      setReliability(reliabilityRows);
      setHots(hotsData);
      setAuthentic(authenticData);
      setRubrics(rubricRows);
      setRemedial(remedialRows);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, [assessmentId, suffix]);

  useEffect(() => {
    if (!can('analytics:read') || !isTeacher) return;
    void apiClient
      .get<AssessmentOption[]>('/psychometrics/assessments')
      .then((rows) => {
        setAssessments(rows);
        setAssessmentId((current) => current || rows[0]?.id || '');
      })
      .catch((err) => toast(messageOf(err), 'error'));
  }, [can, isTeacher, toast]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  async function runAnalysis() {
    setBusy(true);
    try {
      const result = await apiClient.post<AnalysisResult>('/psychometrics/analyze', { assessmentId });
      setAnalysis(result);
      toast(`Analisis selesai: ${result.itemCount} butir, ${result.sampleSize} responden.`, 'success');
      await loadDetails();
    } catch (err) {
      toast(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function openRubric(rubric?: Rubric) {
    setDraft(
      rubric
        ? {
            id: rubric.id,
            name: rubric.name,
            maxScore: String(rubric.maxScore),
            criteria: JSON.stringify(rubric.criteria, null, 2),
            levels: JSON.stringify(rubric.levels, null, 2),
            questionId: rubric.questionId ?? '',
          }
        : { ...emptyDraft },
    );
    setDraftOpen(true);
  }

  async function saveRubric() {
    try {
      const payload = {
        assessmentId,
        questionId: draft.questionId || undefined,
        name: draft.name,
        maxScore: Number(draft.maxScore),
        criteria: parseJson(draft.criteria),
        levels: parseJson(draft.levels),
      };
      if (draft.id) await apiClient.patch(`/psychometrics/rubrics/${draft.id}`, payload);
      else await apiClient.post('/psychometrics/rubrics', payload);
      toast('Rubrik tersimpan.', 'success');
      setDraftOpen(false);
      await loadDetails();
    } catch (err) {
      toast(err instanceof Error ? err.message : messageOf(err), 'error');
    }
  }

  async function deleteRubric(rubric: Rubric) {
    if (!window.confirm(`Hapus rubrik "${rubric.name}"?`)) return;
    try {
      await apiClient.delete(`/psychometrics/rubrics/${rubric.id}?assessmentId=${assessmentId}`);
      toast('Rubrik dihapus.', 'success');
      await loadDetails();
    } catch (err) {
      toast(messageOf(err), 'error');
    }
  }

  if (!can('analytics:read') || !isTeacher) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-rose-600">Halaman ini hanya tersedia untuk guru dan admin sekolah.</p>
        </CardBody>
      </Card>
    );
  }

  const stats = [
    { label: 'Responden', value: analysis?.sampleSize ?? num(reliability[0]?.sampleSize) ?? 0, icon: Activity },
    { label: 'Butir dianalisis', value: analysis?.itemCount ?? items.length, icon: Target },
    { label: 'Reliabilitas', value: `${num(analysis?.coefficient ?? reliability[0]?.coefficient)}`, icon: CheckCircle2 },
    { label: 'HOTS', value: `${num(hots?.hotsPercentage)}%`, icon: FileCheck2 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Psikometrik & Asesmen Lanjutan</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Analisis butir, reliabilitas, kualitas HOTS, rubrik autentik, dan rekomendasi remedial dari data ujian nyata.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDetails()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Muat ulang
          </Button>
          <Button size="sm" onClick={() => void runAnalysis()} disabled={!assessmentId || busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Target className="h-4 w-4" />} Jalankan analisis
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      <Card>
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <Label htmlFor="psycho-assessment">Asesmen</Label>
            <Select id="psycho-assessment" value={assessmentId} onChange={(event) => setAssessmentId(event.target.value)}>
              <option value="">Pilih asesmen</option>
              {assessments.map((item) => (
                <option key={item.id} value={item.id}>{item.name} — {item.subjectName}</option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2 flex items-end">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {analysis ? `Hasil terakhir: ${analysis.assessment.name} · ${analysis.interpretation}` : 'Jalankan analisis untuk menghasilkan riwayat butir dan reliabilitas.'}
            </p>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardBody className="flex items-center gap-3 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950">
                <stat.icon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="text-xl font-bold text-slate-900 dark:text-white">{stat.value}</p>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Analisis butir soal" description="Kesukaran, daya pembeda, korelasi butir-total, dan analisis pengecoh" />
        <DataTable<Row>
          columns={[
            { key: 'stem', label: 'Butir', render: (row) => <span className="line-clamp-1 max-w-xs">{str(row.stem)}</span> },
            { key: 'difficultyIndex', label: 'Kesukaran', render: (row) => num(row.difficultyIndex).toFixed(2) },
            { key: 'discriminationIndex', label: 'Daya pembeda', render: (row) => num(row.discriminationIndex).toFixed(2) },
            { key: 'itemTotalCorrelation', label: 'Point-biserial', render: (row) => num(row.itemTotalCorrelation).toFixed(3) },
            { key: 'significance', label: 'Signifikansi', render: (row) => num(row.significance).toFixed(4) },
            { key: 'interpretation', label: 'Interpretasi', render: (row) => <span className="text-xs">{str(row.interpretation)}</span> },
            { key: 'recommendation', label: 'Rekomendasi', render: (row) => {
              const recommendation = str(row.recommendation);
              const tone = recommendation === 'pertahankan' ? 'success' : recommendation === 'buang-butir' ? 'danger' : 'warning';
              return <Badge tone={tone}>{recommendation}</Badge>;
            } },
          ]}
          rows={analysis?.items ?? items}
          rowKey={(row) => `${str(row.questionId)}-${str(row.computedAt)}`}
          loading={loading}
          emptyMessage="Jalankan analisis pada asesmen dengan minimal 3 hasil ujian."
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Distribusi level kognitif" description={`HOTS: ${num(hots?.hotsCount)}/${num(hots?.total)} butir (${num(hots?.hotsPercentage)}%)`} />
          <CardBody className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hots?.distribution ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis dataKey="level" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Jumlah soal" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Pemeriksaan kualitas HOTS" description={hots?.recommendation} />
          <CardBody>
            {hots?.issues.length ? (
              <ul className="space-y-2">
                {hots.issues.map((issue) => (
                  <li key={issue.questionId} className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    <span className="line-clamp-1 font-medium">{issue.stem}</span>
                    <span className="mt-1 block">{issue.reasons.join(', ')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" /> Semua butir memiliki level kognitif dan indikator.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Riwayat reliabilitas" description="Setiap analisis disimpan sehingga bisa dibandingkan" />
          <DataTable<Row>
            columns={[
              { key: 'method', label: 'Metode' },
              { key: 'coefficient', label: 'Koefisien', render: (row) => num(row.coefficient).toFixed(4) },
              { key: 'sampleSize', label: 'Sampel', render: (row) => num(row.sampleSize) },
              { key: 'computedAt', label: 'Waktu', render: (row) => formatDateTime(str(row.computedAt)) },
            ]}
            rows={reliability}
            rowKey={(row) => str(row.id)}
            loading={loading}
            emptyMessage="Belum ada riwayat reliabilitas."
          />
        </Card>
        <Card>
          <CardHeader title="Riwayat analisis butir" description="Termasuk method, sampel, dan rekomendasi" />
          <DataTable<Row>
            columns={[
              { key: 'stem', label: 'Butir', render: (row) => <span className="line-clamp-1 max-w-[220px]">{str(row.stem)}</span> },
              { key: 'method', label: 'Metode' },
              { key: 'sampleSize', label: 'Sampel', render: (row) => num(row.sampleSize) },
              { key: 'computedAt', label: 'Waktu', render: (row) => formatDateTime(str(row.computedAt)) },
            ]}
            rows={items}
            rowKey={(row) => str(row.id)}
            loading={loading}
            emptyMessage="Belum ada riwayat analisis butir."
          />
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Rubrik asesmen autentik"
          description={`${num(authentic.rubrics.length)} rubrik terpasang · ${num(authentic.manualScores.length)} penilaian manual`}
          action={<Button size="sm" onClick={() => openRubric()} disabled={!assessmentId}><Target className="h-4 w-4" /> Tambah rubrik</Button>}
        />
        <DataTable<Rubric>
          columns={[
            { key: 'name', label: 'Nama', render: (row) => <span className="font-medium">{row.name}</span> },
            { key: 'questionStem', label: 'Butir', render: (row) => <span className="line-clamp-1 max-w-xs">{row.questionStem || 'Seluruh asesmen'}</span> },
            { key: 'maxScore', label: 'Skor maks', render: (row) => row.maxScore },
            { key: 'criteria', label: 'Kriteria', render: (row) => `${Array.isArray(row.criteria) ? row.criteria.length : 0} kriteria` },
          ]}
          rows={rubrics}
          rowKey={(row) => row.id}
          loading={loading}
          emptyMessage="Belum ada rubrik pada asesmen ini."
          actions={(row) => (
            <div className="flex justify-end gap-1">
              <Button variant="ghost" size="sm" onClick={() => openRubric(row)}>Ubah</Button>
              <Button variant="ghost" size="sm" onClick={() => void deleteRubric(row)}>Hapus</Button>
            </div>
          )}
        />
      </Card>

      <Card>
        <CardHeader title="Rekomendasi remedial & pengayaan" description={`${remedial.length} capaian TP memerlukan tindak lanjut`} />
        <DataTable<Row>
          columns={[
            { key: 'studentName', label: 'Siswa', render: (row) => <span className="font-medium">{str(row.studentName)}</span> },
            { key: 'className', label: 'Kelas', render: (row) => str(row.className) || '—' },
            { key: 'tpCode', label: 'TP' },
            { key: 'score', label: 'Penguasaan', render: (row) => `${num(row.score)}%` },
            { key: 'trend', label: 'Tren', render: (row) => str(row.trend) || '—' },
            { key: 'action', label: 'Tindakan', render: (row) => <Badge tone={str(row.action) === 'remedial' ? 'danger' : 'info'}>{str(row.action)}</Badge> },
          ]}
          rows={remedial}
          rowKey={(row) => `${str(row.studentId)}-${str(row.tpId)}`}
          loading={loading}
          emptyMessage="Semua capaian TP sudah di atas ambang batas."
        />
      </Card>

      <Modal
        open={draftOpen}
        title={draft.id ? 'Ubah rubrik' : 'Tambah rubrik'}
        description="Kriteria dan level ditulis dalam format JSON array."
        onClose={() => setDraftOpen(false)}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDraftOpen(false)}>Batal</Button>
            <Button onClick={() => void saveRubric()}>Simpan rubrik</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="rubric-name">Nama rubrik</Label>
              <Input id="rubric-name" value={draft.name} onChange={(event) => setDraft((value) => ({ ...value, name: event.target.value }))} />
            </div>
            <div>
              <Label htmlFor="rubric-score">Skor maksimum</Label>
              <Input id="rubric-score" type="number" min="1" value={draft.maxScore} onChange={(event) => setDraft((value) => ({ ...value, maxScore: event.target.value }))} />
            </div>
          </div>
          <div>
            <Label htmlFor="rubric-question">Butir terkait (opsional)</Label>
            <Select id="rubric-question" value={draft.questionId} onChange={(event) => setDraft((value) => ({ ...value, questionId: event.target.value }))}>
              <option value="">Seluruh asesmen</option>
              {questions.map((question) => <option key={question.id} value={question.id}>{question.stem.slice(0, 90)}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="rubric-criteria">Kriteria (JSON)</Label>
            <Textarea id="rubric-criteria" className="font-mono text-xs" value={draft.criteria} onChange={(event) => setDraft((value) => ({ ...value, criteria: event.target.value }))} />
          </div>
          <div>
            <Label htmlFor="rubric-levels">Tingkat penilaian (JSON)</Label>
            <Textarea id="rubric-levels" className="font-mono text-xs" value={draft.levels} onChange={(event) => setDraft((value) => ({ ...value, levels: event.target.value }))} />
          </div>
          {!questions.length ? (
            <p className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" /> Daftar butir belum termuat; rubrik tetap dapat dibuat untuk seluruh asesmen.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
