import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Flag, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Input, Label } from '../components/ui/field';
import { useToast } from '../components/ui/toast';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import {
  answerKey,
  clearQueuedAnswers,
  queueAnswer,
  queuedAnswers,
  removeQueuedAnswer,
  type QueuedAnswer,
} from '../lib/examQueue';

type Row = Record<string, unknown>;
const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));

interface Available {
  id: string;
  name: string;
  mode: string;
  subjectName: string | null;
  durationMinutes: number;
  startAt: string | null;
  endAt: string | null;
  participantStatus: string;
  finishedAt: string | null;
  fullscreenRequired: boolean;
  kioskRequired: boolean;
  canStart: boolean;
}

interface ExamOption {
  id: string;
  label: string;
  content: string;
}

interface ExamPair {
  id: string;
  leftContent: string;
  rightContent: string;
}

interface ExamQuestion {
  questionId: string;
  points: number;
  packageLabel: string;
  question: {
    id: string;
    type: string;
    stem: string;
    stimulus?: string | null;
    options?: ExamOption[];
    pairs?: ExamPair[];
    rubric?: { maxScore?: number } | null;
  };
}

interface ExamAnswer {
  questionId: string;
  answer: unknown;
  flagged: boolean;
  timeSpentSeconds: number;
  score?: number | null;
}

interface ExamWarning {
  id: string;
  level: string;
  ruleCode: string;
  message: string;
  createdAt: string;
}

interface ExamPayload {
  session: {
    id: string;
    status: string;
    startedAt: string;
    deadlineAt: string;
    syncState: string;
  };
  assessment: {
    id: string;
    name: string;
    durationMinutes: number;
    fullscreenRequired: boolean;
    resultPolicy: string;
    monitoring: {
      warnOnTabSwitch: boolean;
      blockCopyPaste: boolean;
      kioskMode: boolean;
    };
  };
  questions: ExamQuestion[];
  answers: ExamAnswer[];
  warnings: ExamWarning[];
}

interface SessionMeta {
  id: string;
  token: string;
  assessmentId: string;
}

interface AnswerDraft {
  answer: unknown;
  flagged: boolean;
  timeSpentSeconds: number;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Permintaan gagal.';
}

function formatClock(seconds: number | null): string {
  if (seconds === null) return '--:--';
  const safe = Math.max(0, seconds);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function formatDate(value: string | null): string {
  if (!value) return '-';
  return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function deviceInfo(kioskMode = false): Record<string, string | boolean> {
  return {
    userAgent: window.navigator.userAgent,
    platform: window.navigator.platform,
    language: window.navigator.language,
    screen: `${window.screen.width}x${window.screen.height}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    kioskMode,
  };
}

export function ExamPage() {
  const { user, can } = useAuth();
  const { toast } = useToast();
  const [available, setAvailable] = useState<Available[]>([]);
  const [payload, setPayload] = useState<ExamPayload | null>(null);
  const [meta, setMeta] = useState<SessionMeta | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerDraft>>({});
  const answersRef = useRef<Record<string, AnswerDraft>>({});
  const timers = useRef<Record<string, number>>({});
  const finishing = useRef(false);
  const [current, setCurrent] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<'synced' | 'saving' | 'offline'>('synced');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Row | null>(null);
  const [kioskKey, setKioskKey] = useState('');
  const [warnings, setWarnings] = useState<ExamWarning[]>([]);
  const lastDevtoolsAt = useRef(0);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const loadAvailable = useCallback(async () => {
    try {
      const rows = await api<Available[]>('/exam/available');
      setAvailable(rows);
    } catch (error) {
      toast(messageOf(error), 'error');
    }
  }, [toast]);

  const drainQueue = useCallback(
    async (session: SessionMeta) => {
      const queued = await queuedAnswers(session.id);
      if (!queued.length) return;
      try {
        await api(`/exam/sessions/${session.id}/answers`, {
          method: 'POST',
          headers: { 'x-exam-token': session.token },
          body: {
            answers: queued.map((entry) => ({
              questionId: entry.questionId,
              answer: entry.answer,
              flagged: entry.flagged,
              timeSpentSeconds: entry.timeSpentSeconds,
              clientTimestamp: entry.clientTimestamp,
            })),
          },
        });
        for (const entry of queued) await removeQueuedAnswer(entry.key);
        setSyncState('synced');
      } catch {
        setSyncState('offline');
      }
    },
    [],
  );

  const hydrate = useCallback((rows: ExamAnswer[], nextWarnings: ExamWarning[] = []) => {
    const draft: Record<string, AnswerDraft> = {};
    for (const row of rows) {
      draft[row.questionId] = {
        answer: row.answer,
        flagged: row.flagged,
        timeSpentSeconds: row.timeSpentSeconds,
      };
    }
    setAnswers(draft);
    answersRef.current = draft;
    setWarnings(nextWarnings);
  }, []);

  useEffect(() => {
    if (!can('exam:take') || user?.isSuperAdmin) return;
    void loadAvailable();
    const saved = sessionStorage.getItem('ais.examSession');
    if (!saved) return;
    let active = true;
    try {
      const session = JSON.parse(saved) as SessionMeta;
      setMeta(session);
      setBusy(true);
      void api<ExamPayload>(`/exam/sessions/${session.id}`, {
        headers: { 'x-exam-token': session.token },
      })
        .then((data) => {
          if (!active) return;
          setPayload(data);
          hydrate(data.answers, data.warnings ?? []);
          void drainQueue(session);
        })
        .catch(() => {
          if (!active) return;
          sessionStorage.removeItem('ais.examSession');
          setMeta(null);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    } catch {
      sessionStorage.removeItem('ais.examSession');
    }
    return () => {
      active = false;
    };
  }, [can, drainQueue, hydrate, loadAvailable, user?.isSuperAdmin]);

  useEffect(() => {
    return () => {
      for (const timer of Object.values(timers.current)) window.clearTimeout(timer);
    };
  }, []);

  const persist = useCallback(
    async (questionId: string) => {
      if (!meta) return;
      const draft = answersRef.current[questionId];
      if (!draft) return;
      const clientTimestamp = new Date().toISOString();
      setSyncState('saving');
      const entry: QueuedAnswer = {
        key: answerKey(meta.id, questionId),
        sessionId: meta.id,
        questionId,
        answer: draft.answer,
        flagged: draft.flagged,
        timeSpentSeconds: draft.timeSpentSeconds,
        clientTimestamp,
      };
      try {
        await api(`/exam/sessions/${meta.id}/answers`, {
          method: 'POST',
          headers: { 'x-exam-token': meta.token },
          body: {
            answers: [entry],
            deviceInfo: deviceInfo(Boolean(payload?.assessment.monitoring.kioskMode)),
          },
        });
        await removeQueuedAnswer(entry.key);
        setSyncState('synced');
      } catch {
        await queueAnswer(entry);
        setSyncState('offline');
      }
    },
    [meta, payload?.assessment.monitoring.kioskMode],
  );

  const changeAnswer = useCallback(
    (questionId: string, answer: unknown) => {
      setAnswers((currentAnswers) => {
        const previous = currentAnswers[questionId] ?? { flagged: false, timeSpentSeconds: 0 };
        const next = { ...answersRef.current, [questionId]: { ...previous, answer } };
        answersRef.current = next;
        return next;
      });
      window.clearTimeout(timers.current[questionId]);
      timers.current[questionId] = window.setTimeout(() => void persist(questionId), 650);
    },
    [persist],
  );

  const toggleFlag = useCallback(
    (questionId: string) => {
      setAnswers((currentAnswers) => {
        const previous = currentAnswers[questionId] ?? { answer: null, timeSpentSeconds: 0 };
        const next = {
          ...answersRef.current,
          [questionId]: { ...previous, flagged: !previous.flagged },
        };
        answersRef.current = next;
        return next;
      });
      window.clearTimeout(timers.current[questionId]);
      timers.current[questionId] = window.setTimeout(() => void persist(questionId), 100);
    },
    [persist],
  );

  const recordEvent = useCallback(
    (eventType: string, data: Record<string, unknown> = {}) => {
      if (!meta) return;
      void api(`/exam/sessions/${meta.id}/events`, {
        method: 'POST',
        headers: { 'x-exam-token': meta.token },
        body: { events: [{ eventType, payload: data, clientTimestamp: new Date().toISOString() }] },
      }).catch(() => undefined);
    },
    [meta],
  );

  const finish = useCallback(
    async (automatic = false) => {
      if (!meta || !payload || finishing.current) return;
      finishing.current = true;
      setBusy(true);
      try {
        const pending = Object.entries(answersRef.current).map(([questionId, draft]) => ({
          questionId,
          answer: draft.answer,
          flagged: draft.flagged,
          timeSpentSeconds: draft.timeSpentSeconds,
          clientTimestamp: new Date().toISOString(),
        }));
        if (pending.length) {
          await api(`/exam/sessions/${meta.id}/answers`, {
            method: 'POST',
            headers: { 'x-exam-token': meta.token },
            body: { answers: pending },
          });
        }
        await clearQueuedAnswers(meta.id);
        const outcome = await api<{ status: string; showResult: boolean; result: Row | null }>(
          `/exam/sessions/${meta.id}/finish`,
          { method: 'POST', headers: { 'x-exam-token': meta.token }, body: {} },
        );
        sessionStorage.removeItem('ais.examSession');
        setMeta(null);
        setPayload(null);
        setResult(outcome.showResult ? (outcome.result ?? { pending: true }) : { pending: true });
        toast(automatic ? 'Waktu habis. Jawaban berhasil dikumpulkan.' : 'Ujian selesai. Jawaban berhasil dikumpulkan.');
        void loadAvailable();
      } catch (error) {
        setSyncState('offline');
        toast(messageOf(error), 'error');
      } finally {
        finishing.current = false;
        setBusy(false);
      }
    },
    [loadAvailable, meta, payload, toast],
  );

  const handleTerminated = useCallback(
    (reason?: string) => {
      sessionStorage.removeItem('ais.examSession');
      setMeta(null);
      setPayload(null);
      setWarnings([]);
      setResult({ pending: true });
      toast(reason ? `Sesi dihentikan pengawas: ${reason}` : 'Sesi ujian dihentikan pengawas.', 'error');
      void loadAvailable();
    },
    [loadAvailable, toast],
  );

  useEffect(() => {
    if (!payload) return;
    const deadline = new Date(payload.session.deadlineAt).getTime();
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0 && !finishing.current) void finish(true);
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [finish, payload]);

  useEffect(() => {
    if (!meta) return;
    const beat = () => {
      void api(`/exam/sessions/${meta.id}/heartbeat`, {
        method: 'POST',
        headers: { 'x-exam-token': meta.token },
        body: {},
      }).catch(() => setSyncState('offline'));
    };
    beat();
    const interval = window.setInterval(beat, 30_000);
    return () => window.clearInterval(interval);
  }, [meta]);

  useEffect(() => {
    if (!payload) return;
    const monitoring = payload.assessment.monitoring;
    const onBlur = () => recordEvent('window_blur');
    const onFocus = () => recordEvent('window_focus');
    const onVisibility = () => {
      if (document.hidden && monitoring.warnOnTabSwitch) recordEvent('visibility_hidden');
    };
    const onFullscreenChange = () => {
      if (
        !document.fullscreenElement &&
        (payload.assessment.fullscreenRequired || monitoring.kioskMode)
      ) {
        recordEvent('fullscreen_exit');
      }
    };
    const block = (event: Event, eventType: string) => {
      recordEvent(eventType);
      if (monitoring.blockCopyPaste) event.preventDefault();
    };
    const onCopy = (event: ClipboardEvent) => block(event, 'copy_attempt');
    const onPaste = (event: ClipboardEvent) => block(event, 'paste_attempt');
    const onContext = (event: MouseEvent) => {
      recordEvent('context_menu');
      event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase();
      const devtoolsShortcut =
        event.key === 'F12' || (event.ctrlKey && event.shiftKey && ['I', 'J', 'C'].includes(key));
      if (!devtoolsShortcut) return;
      event.preventDefault();
      recordEvent('devtools_attempt');
    };
    const onResize = () => {
      const gap = Math.max(window.outerWidth - window.innerWidth, window.outerHeight - window.innerHeight);
      if (gap <= 180) return;
      const now = Date.now();
      if (now - lastDevtoolsAt.current < 30_000) return;
      lastDevtoolsAt.current = now;
      recordEvent('devtools_attempt');
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [payload, recordEvent]);

  useRealtime(
    (message) => {
      if (!meta || !payload) return;
      if (message.type === 'exam:warning' && message.payload.sessionId === meta.id) {
        const warning: ExamWarning = {
          id: text(message.payload.warningId),
          level: text(message.payload.level) || 'attention',
          ruleCode: text(message.payload.ruleCode),
          message: text(message.payload.message) || 'Peringatan integritas tercatat.',
          createdAt: message.at ?? new Date().toISOString(),
        };
        setWarnings((current) => [warning, ...current.filter((item) => item.id !== warning.id)]);
        toast(warning.message, 'error');
      }
      if (message.type === 'exam:terminated' && message.payload.sessionId === meta.id) {
        handleTerminated(text(message.payload.reason));
      }
    },
    Boolean(meta && payload),
  );

  const start = useCallback(
    async (item: Available) => {
      setBusy(true);
      try {
        if (item.fullscreenRequired || item.kioskRequired) {
          void document.documentElement.requestFullscreen?.().catch(() => undefined);
        }
        const seed = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);
        const data = await api<ExamPayload & { token: string; resumed: boolean }>(
          `/exam/${item.id}/start`,
          {
            method: 'POST',
            body: {
              clientSeed: seed,
              deviceInfo: deviceInfo(item.kioskRequired),
              sebKey: item.kioskRequired ? kioskKey.trim() : undefined,
            },
          },
        );
        const session: SessionMeta = {
          id: data.session.id,
          token: data.token,
          assessmentId: item.id,
        };
        sessionStorage.setItem('ais.examSession', JSON.stringify(session));
        setMeta(session);
        setPayload(data);
        hydrate(data.answers, data.warnings ?? []);
        setCurrent(0);
        setResult(null);
        if (data.resumed) await drainQueue(session);
        toast(data.resumed ? 'Sesi ujian dipulihkan.' : 'Ujian dimulai. Semoga berhasil.');
      } catch (error) {
        toast(messageOf(error), 'error');
      } finally {
        setBusy(false);
      }
    },
    [drainQueue, hydrate, kioskKey, toast],
  );

  const viewResult = useCallback(
    async (assessmentId: string) => {
      setBusy(true);
      try {
        const data = await api<{ available: boolean; result: Row | null }>(`/exam/results/${assessmentId}`);
        if (!data.available) toast('Hasil belum diterbitkan guru.', 'info');
        else setResult(data.result ?? {});
      } catch (error) {
        toast(messageOf(error), 'error');
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  if (!can('exam:take') || user?.isSuperAdmin) {
    return (
      <Card>
        <CardHeader title="Ujian Saya" description="Antarmuka ini khusus untuk akun siswa." />
        <CardBody>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Gunakan menu Asesmen untuk menyiapkan ujian. Siswa dapat membuka halaman ini setelah diberi akses ujian.
          </p>
        </CardBody>
      </Card>
    );
  }

  if (result) {
    const pending = Boolean(result.pending);
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Card>
          <CardHeader title={pending ? 'Hasil menunggu pemrosesan' : 'Hasil ujian'} description="Ringkasan hasil akhir asesmen." />
          <CardBody className="space-y-4">
            {pending ? (
              <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                Jawaban tersimpan. Guru belum menerbitkan hasil atau masih melakukan koreksi manual.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
                  <p className="text-xs text-slate-500">Nilai</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{text(result.totalScore)}</p>
                  <p className="text-xs text-slate-400">dari {text(result.maxScore)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
                  <p className="text-xs text-slate-500">Persentase</p>
                  <p className="mt-1 text-2xl font-bold text-brand-600">{text(result.percentage)}%</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
                  <p className="text-xs text-slate-500">Status</p>
                  <p className="mt-1 text-2xl font-bold">
                    {result.passed ? <span className="text-emerald-600">Lulus</span> : <span className="text-rose-600">Belum lulus</span>}
                  </p>
                </div>
              </div>
            )}
            <Button
              variant="outline"
              onClick={() => {
                setResult(null);
                void loadAvailable();
              }}
            >
              Kembali ke daftar ujian
            </Button>
          </CardBody>
        </Card>
      </div>
    );
  }

  if (!payload || !meta) {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader title="Ujian Tersedia" description="Pilih asesmen yang dijadwalkan untuk Anda." />
          <CardBody>
            {busy ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Memuat sesi...
              </div>
            ) : available.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada ujian yang tersedia saat ini.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {available.map((item) => (
                  <div key={item.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{item.name}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {item.subjectName ?? '-'} · {item.durationMinutes} menit · {item.mode}
                        </p>
                      </div>
                      <Badge tone={item.canStart ? 'success' : 'neutral'}>
                        {item.participantStatus === 'finished' ? 'Selesai' : item.canStart ? 'Siap' : 'Ditutup'}
                      </Badge>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">Mulai: {formatDate(item.startAt)}</p>
                    <p className="text-xs text-slate-500">Akhir: {formatDate(item.endAt)}</p>
                    {item.kioskRequired ? (
                      <div className="mt-3">
                        <Label required>Kunci kiosk / SEB</Label>
                        <Input
                          type="password"
                          value={kioskKey}
                          onChange={(event) => setKioskKey(event.target.value)}
                          placeholder="Masukkan kunci dari pengawas"
                        />
                      </div>
                    ) : null}
                    <div className="mt-4 flex gap-2">
                      {item.canStart ? (
                        <Button size="sm" disabled={busy || (item.kioskRequired && !kioskKey.trim())} onClick={() => void start(item)}>
                          {item.participantStatus === 'in_progress' ? 'Lanjutkan' : 'Mulai ujian'}
                        </Button>
                      ) : null}
                      {item.participantStatus === 'finished' ? (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void viewResult(item.id)}>
                          Lihat hasil
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    );
  }

  const question = payload.questions[current];
  const selected = (questionId: string): string[] => {
    const value = answers[questionId]?.answer;
    return Array.isArray(value) ? value.map((item) => String(item)) : [];
  };
  const setSelected = (questionId: string, values: string[]) => changeAnswer(questionId, values);
  const answerText = (questionId: string): string => {
    const value = answers[questionId]?.answer;
    if (typeof value === 'string') return value;
    const object = asObject(value);
    return object.text === undefined ? '' : String(object.text);
  };
  const matchValue = (questionId: string, pairId: string): string =>
    String(asObject(answers[questionId]?.answer)[pairId] ?? '');
  const setMatch = (questionId: string, pairId: string, value: string) =>
    changeAnswer(questionId, { ...asObject(answers[questionId]?.answer), [pairId]: value });
  const answeredCount = payload.questions.filter((item) => {
    const draft = answers[item.questionId];
    if (!draft || draft.answer === undefined || draft.answer === null) return false;
    if (Array.isArray(draft.answer)) return draft.answer.length > 0;
    if (typeof draft.answer === 'string') return draft.answer.trim().length > 0;
    return Object.values(asObject(draft.answer)).some((value) => String(value).trim().length > 0);
  }).length;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={payload.assessment.name}
          description={`${payload.questions.length} soal · ${answeredCount} terjawab`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={syncState === 'offline' ? 'warning' : syncState === 'saving' ? 'info' : 'success'}>
                {syncState === 'offline' ? 'Tersimpan lokal' : syncState === 'saving' ? 'Menyimpan...' : 'Tersinkron'}
              </Badge>
              <Badge tone={remaining !== null && remaining < 60 ? 'danger' : 'brand'}>{formatClock(remaining)}</Badge>
            </div>
          }
        />
      </Card>

      {warnings.length ? (
        <Card className="border-amber-300 dark:border-amber-800">
          <CardHeader
            title="Peringatan pengawas"
            description="Aktivitas ini tercatat dan dapat ditindaklanjuti oleh pengawas."
            action={<Badge tone="warning">{warnings.length} peringatan</Badge>}
          />
          <CardBody>
            <ul className="space-y-2 text-sm text-amber-800 dark:text-amber-200">
              {warnings.slice(0, 5).map((warning) => (
                <li key={warning.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={warning.level === 'review' ? 'danger' : 'warning'}>{warning.level}</Badge>
                  <span>{warning.message}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <Card className="h-fit">
          <CardHeader title="Navigasi" description="Klik nomor untuk berpindah soal." />
          <CardBody>
            <div className="grid grid-cols-5 gap-2">
              {payload.questions.map((item, index) => {
                const draft = answers[item.questionId];
                const done = draft?.answer !== undefined && draft.answer !== null;
                return (
                  <button
                    key={item.questionId}
                    type="button"
                    onClick={() => {
                      setCurrent(index);
                      recordEvent('question:navigate', { questionId: item.questionId });
                    }}
                    className={`relative flex h-9 items-center justify-center rounded-lg border text-xs font-semibold transition ${
                      index === current
                        ? 'border-brand-500 bg-brand-600 text-white'
                        : done
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {index + 1}
                    {draft?.flagged ? <Flag className="absolute -right-1 -top-1 h-3 w-3 fill-amber-400 text-amber-500" /> : null}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void drainQueue(meta)}>
                <RefreshCw className="h-4 w-4" /> Sinkron
              </Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void finish()}>
                Selesai
              </Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          {question ? (
            <>
              <CardHeader
                title={`Soal ${current + 1} dari ${payload.questions.length}`}
                description={`Bobot ${question.points} poin · Paket ${question.packageLabel}`}
                action={
                  <Button
                    size="sm"
                    variant={answers[question.questionId]?.flagged ? 'secondary' : 'outline'}
                    onClick={() => toggleFlag(question.questionId)}
                  >
                    <Flag className="h-4 w-4" /> Tandai
                  </Button>
                }
              />
              <CardBody className="space-y-5">
                {question.question.stimulus ? (
                  <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {question.question.stimulus}
                  </div>
                ) : null}
                <p className="whitespace-pre-wrap text-base font-medium leading-relaxed text-slate-900 dark:text-white">
                  {question.question.stem}
                </p>

                {(question.question.type === 'multiple_choice' || question.question.type === 'multiple_response') && (
                  <div className="space-y-2">
                    {(question.question.options ?? []).map((option) => {
                      const checked = selected(question.questionId).includes(option.label);
                      return (
                        <label
                          key={option.id}
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                            checked
                              ? 'border-brand-500 bg-brand-50 dark:bg-brand-950'
                              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                          }`}
                        >
                          <input
                            type={question.question.type === 'multiple_choice' ? 'radio' : 'checkbox'}
                            name={`q-${question.questionId}`}
                            checked={checked}
                            onChange={() => {
                              const values = selected(question.questionId);
                              if (question.question.type === 'multiple_choice') setSelected(question.questionId, [option.label]);
                              else
                                setSelected(
                                  question.questionId,
                                  checked ? values.filter((value) => value !== option.label) : [...values, option.label],
                                );
                            }}
                            className="mt-0.5 h-4 w-4 accent-brand-600"
                          />
                          <span className="text-sm text-slate-700 dark:text-slate-200">
                            <strong className="mr-2">{option.label}.</strong>
                            {option.content}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {question.question.type === 'short_answer' && (
                  <div>
                    <Label htmlFor={`answer-${question.questionId}`}>Jawaban Anda</Label>
                    <Input
                      id={`answer-${question.questionId}`}
                      value={answerText(question.questionId)}
                      onChange={(event) => changeAnswer(question.questionId, event.target.value)}
                      placeholder="Tuliskan jawaban"
                    />
                  </div>
                )}

                {question.question.type === 'matching' && (
                  <div className="space-y-3">
                    {(question.question.pairs ?? []).map((pair) => (
                      <div key={pair.id} className="grid gap-2 sm:grid-cols-2">
                        <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">{pair.leftContent}</div>
                        <SelectPair
                          value={matchValue(question.questionId, pair.id)}
                          options={(question.question.pairs ?? []).map((item) => item.rightContent)}
                          onChange={(value) => setMatch(question.questionId, pair.id, value)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                  <Button variant="outline" size="sm" disabled={current === 0} onClick={() => setCurrent((value) => value - 1)}>
                    <ChevronLeft className="h-4 w-4" /> Sebelumnya
                  </Button>
                  {current < payload.questions.length - 1 ? (
                    <Button size="sm" onClick={() => setCurrent((value) => value + 1)}>
                      Berikutnya <ChevronRight className="h-4 w-4" />
                    </Button>
                  ) : (
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => void finish()}>
                      <CheckCircle2 className="h-4 w-4" /> Kumpulkan jawaban
                    </Button>
                  )}
                </div>
              </CardBody>
            </>
          ) : (
            <CardBody>
              <AlertCircle className="mx-auto h-8 w-8 text-amber-500" />
              <p className="mt-3 text-center text-sm text-slate-500">Soal tidak tersedia.</p>
            </CardBody>
          )}
        </Card>
      </div>
    </div>
  );
}

function SelectPair({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <option value="">Pilih jawaban</option>
      {[...new Set(options)].map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}
