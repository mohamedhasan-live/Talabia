import { useCallback, useEffect, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { useToast } from '@/app/toast';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
} from '@/components/ui';
import {
  completeModuleQuiz,
  getEmployeeProgress,
  listOnboardingTracks,
  type EmployeeOnboardingProgress,
  type OnboardingModule,
  type OnboardingTrack,
} from '@/services/onboarding-service';

export function OnboardingPage() {
  const { snapshot } = useAuth();
  const actor = useActor();
  const toast = useToast();

  const [tracks, setTracks] = useState<OnboardingTrack[]>([]);
  const [selectedTrack, setSelectedTrack] = useState<OnboardingTrack | null>(null);
  const [activeModule, setActiveModule] = useState<OnboardingModule | null>(null);
  const [progress, setProgress] = useState<EmployeeOnboardingProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // حالة الاختبار التفاعلي (Quiz state)
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizScore, setQuizScore] = useState<number | null>(null);

  const activeCompanyId = snapshot?.activeCompanyId ?? null;
  const membershipId = actor?.membershipId ?? 'current-mem';

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    setLoading(true);
    setError(null);
    try {
      const trackRows = await listOnboardingTracks(activeCompanyId);
      setTracks(trackRows);
      if (trackRows.length > 0 && !selectedTrack) {
        setSelectedTrack(trackRows[0]);
      }
      const p = await getEmployeeProgress(activeCompanyId, membershipId);
      setProgress(p);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل مسارات التأهيل والتدريب');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, membershipId, selectedTrack]);

  useEffect(() => {
    void load();
  }, [load]);

  function startModule(module: OnboardingModule) {
    setActiveModule(module);
    setQuizAnswers({});
    setQuizSubmitted(false);
    setQuizScore(null);
  }

  async function submitQuiz() {
    if (!activeModule || !selectedTrack || !activeCompanyId) return;
    let correct = 0;
    for (const q of activeModule.quiz) {
      if (quizAnswers[q.id] === q.correctOptionIndex) {
        correct++;
      }
    }
    const scorePct = Math.round((correct / activeModule.quiz.length) * 100);
    setQuizScore(scorePct);
    setQuizSubmitted(true);

    if (scorePct >= 70) {
      const allModuleIds = selectedTrack.modules.map((m) => m.id);
      const nextProgress = await completeModuleQuiz(
        activeCompanyId,
        membershipId,
        selectedTrack.id,
        activeModule.id,
        scorePct,
        allModuleIds,
      );
      setProgress(nextProgress);
      toast.success(`أحسنت! اجتزت الوحدة بنجاح بنسبة ${scorePct}%`);
    } else {
      toast.error(`النسبة المحققة ${scorePct}%. حاول مراجعة النقاط الإرشادية وإعادة الاختبار.`);
    }
  }

  const currentTrackModules = selectedTrack?.modules ?? [];
  const completedCount = currentTrackModules.filter((m) => progress?.completedModuleIds.includes(m.id)).length;
  const progressPct = currentTrackModules.length > 0 ? Math.round((completedCount / currentTrackModules.length) * 100) : 0;

  return (
    <div className="page">
      <PageHeader
        title="التأهيل والتدريب السريع للوردية (Micro-Learning)"
        subtitle="مسارات تدريبية مركزة (3-5 دقائق) تدعم الموظفين الجدد بالتعليمات واختبارات الفهم قبل استلام المهام."
        actions={
          <Button icon="refresh" onClick={() => void load()}>
            تحديث
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      {/* بطاقة الإنجاز والشهادة الرقمية */}
      {progress?.certified ? (
        <Card
          style={{
            marginBottom: 20,
            background: 'linear-gradient(90deg, rgba(34, 197, 94, 0.12) 0%, rgba(56, 189, 248, 0.12) 100%)',
            border: '1px solid rgba(34, 197, 94, 0.35)',
          }}
        >
          <div className="card-body row spread wrap" style={{ gap: 16, alignItems: 'center' }}>
            <div className="row" style={{ gap: 14, alignItems: 'center' }}>
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  display: 'grid',
                  placeItems: 'center',
                  background: 'var(--success)',
                  color: '#ffffff',
                  fontSize: 26,
                }}
              >
                🎓
              </div>
              <div>
                <h3 className="strong" style={{ fontSize: 18 }}>
                  مبارك! أنت حاصل على شهادة التأهيل والجاهزية التشغيلية
                </h3>
                <p className="small muted">
                  تم اجتياز جميع متطلبات مسار «{selectedTrack?.title}» وأنت مؤهل بالكامل لاستلام ورديات العمل الميدانية.
                </p>
              </div>
            </div>
            <Badge tone="success">معتمد ومؤهل للتشغيل</Badge>
          </div>
        </Card>
      ) : null}

      {/* مسارات التدريب واختيار المسار */}
      <div className="row wrap" style={{ gap: 10, marginBottom: 16 }}>
        {tracks.map((trk) => (
          <button
            key={trk.id}
            type="button"
            className={`btn ${selectedTrack?.id === trk.id ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setSelectedTrack(trk)}
          >
            {trk.title}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingBlock label="جارٍ تحميل مسارات التدريب والتأهيل..." />
      ) : !selectedTrack ? (
        <EmptyState icon="book" title="لا مسار محدد" />
      ) : (
        <div className="col" style={{ gap: 16 }}>
          {/* كارت تعريف المسار ونسبة الإنجاز */}
          <Card>
            <div className="card-body col" style={{ gap: 12 }}>
              <div className="row spread" style={{ alignItems: 'flex-start' }}>
                <div>
                  <h2 className="strong" style={{ fontSize: 20 }}>{selectedTrack.title}</h2>
                  <p className="small muted" style={{ marginTop: 2 }}>{selectedTrack.description}</p>
                </div>
                <Badge tone="info">مستهدف: {selectedTrack.roleTarget}</Badge>
              </div>

              {/* شريط التقدم */}
              <div>
                <div className="row spread small" style={{ marginBottom: 6 }}>
                  <span>نسبة إنجاز المسار التدريبي:</span>
                  <span className="strong">{progressPct}% ({completedCount} من {currentTrackModules.length} وحدات)</span>
                </div>
                <div
                  style={{
                    width: '100%',
                    height: 8,
                    borderRadius: 4,
                    background: 'var(--surface-sunken)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: '100%',
                      background: progressPct === 100 ? 'var(--success)' : 'var(--primary)',
                      transition: 'width 0.4s ease',
                    }}
                  />
                </div>
              </div>
            </div>
          </Card>

          {/* قائمة وحدات المسار (Micro-Modules) */}
          <div className="col" style={{ gap: 12 }}>
            <h3 className="strong" style={{ fontSize: 16 }}>وحدات التعلم والتحقق السريع (3-5 دقائق لكل وحدة):</h3>
            {currentTrackModules.map((mod, index) => {
              const isCompleted = progress?.completedModuleIds.includes(mod.id);
              const score = progress?.quizScores[mod.id];
              return (
                <Card key={mod.id}>
                  <div className="card-body row spread wrap" style={{ gap: 16, alignItems: 'center' }}>
                    <div className="row" style={{ gap: 14, alignItems: 'center' }}>
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: '50%',
                          display: 'grid',
                          placeItems: 'center',
                          background: isCompleted ? 'rgba(34, 197, 94, 0.15)' : 'var(--surface-sunken)',
                          color: isCompleted ? 'var(--success)' : 'var(--muted)',
                          fontWeight: 800,
                          fontSize: 16,
                        }}
                      >
                        {isCompleted ? '✓' : index + 1}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 16 }}>{mod.title}</div>
                        <div className="small muted" style={{ marginTop: 2 }}>
                          {mod.summary} · <span className="tiny font-mono">⏱️ {mod.durationMinutes} دقائق</span>
                        </div>
                      </div>
                    </div>

                    <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                      {isCompleted ? (
                        <Badge tone="success">مكتمل بنتيجة {score}%</Badge>
                      ) : (
                        <Badge tone="muted">قيد الانتظار</Badge>
                      )}
                      <Button
                        variant={isCompleted ? 'outline' : 'primary'}
                        size="sm"
                        icon={isCompleted ? 'eye' : 'play'}
                        onClick={() => startModule(mod)}
                      >
                        {isCompleted ? 'مراجعة الوحدة' : 'بدء التعلم والاختبار'}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* نافذة تعلم واختبار الوحدة (Module View & Quiz Modal) */}
      {activeModule ? (
        <Modal
          open={Boolean(activeModule)}
          onClose={() => setActiveModule(null)}
          title={`وحدة التدريب: ${activeModule.title}`}
        >
          <div className="col" style={{ gap: 18 }}>
            {/* ملخص الوحدة والنقاط الإرشادية */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'var(--surface-sunken)',
                borderRight: '4px solid var(--primary)',
              }}
            >
              <div className="strong small">النقاط الإرشادية القياسية للوردية:</div>
              <ul style={{ paddingRight: 20, margin: '8px 0 0 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {activeModule.guidePoints.map((pt, i) => (
                  <li key={i} className="small" style={{ lineHeight: 1.6 }}>
                    {pt}
                  </li>
                ))}
              </ul>
            </div>

            {/* الاختبار السريع (Interactive Quiz) */}
            <div>
              <div className="row spread" style={{ alignItems: 'center', marginBottom: 10 }}>
                <span className="strong" style={{ fontSize: 15 }}>اختبار التحقق الفوري (Quick Quiz):</span>
                <span className="tiny muted">{activeModule.quiz.length} أسئلة</span>
              </div>

              <div className="col" style={{ gap: 14 }}>
                {activeModule.quiz.map((q, qIndex) => {
                  const selectedOpt = quizAnswers[q.id];
                  const isCorrect = selectedOpt === q.correctOptionIndex;
                  return (
                    <Card key={q.id}>
                      <div className="card-body col" style={{ gap: 8, padding: 14 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>
                          {qIndex + 1}. {q.question}
                        </div>
                        <div className="col" style={{ gap: 6, marginTop: 4 }}>
                          {q.options.map((opt, optIndex) => {
                            const isChecked = selectedOpt === optIndex;
                            let optBg = 'transparent';
                            if (quizSubmitted) {
                              if (optIndex === q.correctOptionIndex) optBg = 'rgba(34, 197, 94, 0.15)';
                              else if (isChecked && !isCorrect) optBg = 'rgba(239, 68, 68, 0.15)';
                            }
                            return (
                              <label
                                key={optIndex}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '8px 12px',
                                  borderRadius: 8,
                                  cursor: 'pointer',
                                  background: isChecked && !quizSubmitted ? 'var(--surface-sunken)' : optBg,
                                  border: '1px solid var(--border)',
                                }}
                              >
                                <input
                                  type="radio"
                                  name={`quiz-q-${q.id}`}
                                  checked={isChecked}
                                  onChange={() => {
                                    if (!quizSubmitted) {
                                      setQuizAnswers((prev) => ({ ...prev, [q.id]: optIndex }));
                                    }
                                  }}
                                  disabled={quizSubmitted}
                                />
                                <span className="small">{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>

            {/* نتيجة الاختبار وأزرار الإجراء */}
            {quizSubmitted && quizScore !== null ? (
              <div
                style={{
                  padding: 14,
                  borderRadius: 10,
                  textAlign: 'center',
                  background: quizScore >= 70 ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                  border: `1px solid ${quizScore >= 70 ? 'var(--success)' : 'var(--danger)'}`,
                }}
              >
                <div style={{ fontSize: 20, fontWeight: 800 }}>
                  النتيجة المحققة: {quizScore}%
                </div>
                <div className="small muted" style={{ marginTop: 2 }}>
                  {quizScore >= 70
                    ? '🎉 ممتاز! تم اعتماد إتمام هذه الوحدة وتوثيقها في سجلك التدريبي.'
                    : 'لم تحقق نسبة النجاح (70%). يُرجى مراجعة النقاط الإرشادية بالأعلى والمحاولة ثانية.'}
                </div>
              </div>
            ) : null}

            <div className="row spread" style={{ marginTop: 8 }}>
              <Button variant="ghost" onClick={() => setActiveModule(null)}>
                إغلاق
              </Button>
              {!quizSubmitted ? (
                <Button
                  variant="primary"
                  icon="check"
                  disabled={Object.keys(quizAnswers).length < activeModule.quiz.length}
                  onClick={() => void submitQuiz()}
                >
                  تسليم إجابات الاختبار
                </Button>
              ) : (
                <Button variant="outline" onClick={() => startModule(activeModule)}>
                  إعادة المحاولة
                </Button>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
