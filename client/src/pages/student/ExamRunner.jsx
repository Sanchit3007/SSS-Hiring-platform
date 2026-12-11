import React, { useCallback, useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import LoadingSpinner from '../../components/LoadingSpinner';
import AlertMessage from '../../components/AlertMessage';
import { ExamProctoringControls, ExamProctoringNotices, ExamWarnings, useExamProctoring } from '../../components/ExamProctoring';
import ExamDeviceSetup, { useExamDevices } from '../../components/ExamDeviceSetup';
import { hasExtendedDisplay, isExamFullscreen } from '../../utils/examFullscreen';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Flag,
  ArrowLeft,
  ArrowRight,
  Send,
  HelpCircle,
  RotateCcw,
} from 'lucide-react';

const hasAnswer = (answer) => typeof answer === 'string' ? Boolean(answer.trim()) : answer != null && answer !== -1;

const buildAnswerPayload = (answers) => Object.entries(answers)
  .filter(([, answer]) => hasAnswer(answer))
  .map(([questionId, answer]) => typeof answer === 'string'
    ? { questionId, textAnswer: answer }
    : { questionId, selectedOption: answer });

const ActiveExam = ({ attemptId }) => {
  const navigate = useNavigate();
  const { admitAttempt, reset } = useExamDevices();
  const runnerRef = useRef(null);
  const headerRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paperTitle, setPaperTitle] = useState('Examination');
  const [totalMarks, setTotalMarks] = useState(0);
  const [questions, setQuestions] = useState([]);
  const [papers, setPapers] = useState([]);
  const [selectedSection, setSelectedSection] = useState('all');
  const [currentQIndex, setCurrentQIndex] = useState(0);

  const [answers, setAnswers] = useState({});
  const latestAnswers = useRef({});
  const saveTimer = useRef(null);
  const saveQueue = useRef(Promise.resolve());
  const submitInProgress = useRef(false);
  const getProctoringAnswers = useCallback(() => buildAnswerPayload(latestAnswers.current), []);
  const handleProctoringSubmission = useCallback(() => {
    submitInProgress.current = true;
    clearTimeout(saveTimer.current);
    navigate(`/student/exam-result/${attemptId}`, { replace: true });
  }, [attemptId, navigate]);
  const [flagged, setFlagged] = useState({});
  const [savingStatus, setSavingStatus] = useState('All changes saved');

  // Timer State
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [deadline, setDeadline] = useState(null);
  const [driveId, setDriveId] = useState(null);
  const proctoring = useExamProctoring(attemptId, Boolean(deadline) && !loading, submitInProgress, getProctoringAnswers, handleProctoringSubmission);
  const canInteract = proctoring.enabled && proctoring.fullscreen && !proctoring.extendedDisplay;

  // Submit Confirmation Modal
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!canInteract) setShowSubmitModal(false);
  }, [canInteract]);

  useEffect(() => {
    const runner = runnerRef.current;
    const header = headerRef.current;
    if (!runner || !header) return;
    const updateHeaderHeight = () => runner.style.setProperty('--exam-header-height', `${header.offsetHeight}px`);
    updateHeaderHeight();
    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(header);
    return () => observer.disconnect();
  }, [loading]);

  // Fetch Attempt and initialize
  useEffect(() => {
    const fetchAttempt = async () => {
      try {
        setLoading(true);
        const res = await axiosClient.get(`/exams/attempt/${attemptId}`);
        if (res.data.success) {
          if (res.data.isExpired || res.data.submissionStatus === 'submitted' || res.data.submissionStatus === 'auto-submitted') {
            navigate(`/student/exam-result/${attemptId}`);
            return;
          }

          setPaperTitle(res.data.paperTitle || 'Examination');
          setTotalMarks(res.data.totalMarks || 0);
          setQuestions(res.data.questions || []);
          setPapers(res.data.papers || []);
          setDeadline(new Date(res.data.deadline));
          setDriveId(res.data.driveId);
          proctoring.syncWarnings(res.data.proctoring);

          // Calculate initial remaining seconds
          const diff = Math.max(0, Math.floor((new Date(res.data.deadline) - new Date()) / 1000));
          setRemainingSeconds(diff);

          // Populate previously saved draft answers
          const ansMap = {};
          const questionTypes = new Map((res.data.questions || []).map((question) => [String(question._id), question.questionType]));
          for (const saved of res.data.savedAnswers || []) {
            const questionId = String(saved.questionId);
            if (!questionTypes.has(questionId)) continue;
            const answer = questionTypes.get(questionId) === 'fill-in-the-blank' ? saved.textAnswer : saved.selectedOption;
            if (hasAnswer(answer)) ansMap[questionId] = answer;
          }
          latestAnswers.current = ansMap;
          setAnswers(ansMap);
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to initialize examination');
      } finally {
        setLoading(false);
      }
    };

    fetchAttempt();
    return () => clearTimeout(saveTimer.current);
  }, [attemptId]);

  // Countdown Timer Hook
  useEffect(() => {
    if (!deadline) return;

    const interval = setInterval(() => {
      const now = new Date();
      const diff = Math.max(0, Math.floor((new Date(deadline) - now) / 1000));
      setRemainingSeconds(diff);

      if (diff <= 0) {
        clearInterval(interval);
        handleSubmitExam();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [deadline]);

  const scheduleDraftSave = (currentAnswers, delay = 450) => {
    clearTimeout(saveTimer.current);
    setSavingStatus('Saving draft...');
    saveTimer.current = setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        if (submitInProgress.current || currentAnswers !== latestAnswers.current) return;
        try {
          await axiosClient.post(`/exams/save-answers/${attemptId}`, { answers: buildAnswerPayload(currentAnswers) });
          if (currentAnswers === latestAnswers.current) setSavingStatus('All changes saved');
        } catch {
          if (currentAnswers === latestAnswers.current && !submitInProgress.current) setSavingStatus('Draft save failed');
        }
      });
    }, delay);
  };

  const acceptsExamInput = () => canInteract && !submitInProgress.current && !hasExtendedDisplay() && isExamFullscreen();

  const openSubmitModal = () => {
    if (acceptsExamInput()) setShowSubmitModal(true);
  };

  const selectQuestion = (index) => {
    if (acceptsExamInput()) setCurrentQIndex(index);
  };

  const handleAnswerChange = (value) => {
    if (!acceptsExamInput()) return;
    const questionId = String(questions[currentQIndex]._id);
    const updated = { ...latestAnswers.current };
    if (value === undefined) delete updated[questionId];
    else updated[questionId] = value;
    latestAnswers.current = updated;
    setAnswers(updated);
    scheduleDraftSave(updated, typeof value === 'string' ? 450 : 0);
  };

  const handleToggleFlag = () => {
    const activeQ = questions[currentQIndex];
    if (!activeQ || !acceptsExamInput()) return;

    setFlagged({
      ...flagged,
      [String(activeQ._id)]: !flagged[String(activeQ._id)],
    });
  };

  // Submit Exam
  const handleSubmitExam = async () => {
    if (submitInProgress.current) return;
    submitInProgress.current = true;
    clearTimeout(saveTimer.current);
    try {
      setSubmitting(true);
      setError('');
      await proctoring.waitForEvents();

      const res = await axiosClient.post(`/exams/submit/${attemptId}`, {
        answers: buildAnswerPayload(latestAnswers.current),
      });

      if (res.data.success) {
        navigate(`/student/exam-result/${attemptId}`);
      }
    } catch (err) {
      submitInProgress.current = false;
      scheduleDraftSave(latestAnswers.current, 0);
      setError(err.response?.data?.message || 'Failed to submit examination');
      setSubmitting(false);
      setShowSubmitModal(false);
    }
  };

  if (loading) return <LoadingSpinner text="Starting exam environment..." />;

  const formatTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const currentQ = questions[currentQIndex];
  const isFillIn = currentQ?.questionType === 'fill-in-the-blank';
  const answeredCount = Object.values(answers).filter(hasAnswer).length;
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const isUrgent = remainingSeconds < 300; // less than 5 minutes

  const returnToStart = () => {
    reset();
    const startPage = driveId ? `/student/exam-instructions/${driveId}` : '/student/my-drives';
    navigate(startPage, { replace: true, state: { devicesDenied: true } });
  };

  return (
    <div ref={runnerRef} className="exam-runner d-flex flex-column min-vh-100 bg-light">
      {/* Sticky Header with Countdown */}
      <header ref={headerRef} className="exam-header py-2 py-md-3 px-2 px-md-4">
        <div className="container-fluid d-flex flex-wrap justify-content-between align-items-center gap-2 gap-md-3">
          <div className="exam-question-summary">
            <h5 className="fw-bold mb-0 text-dark text-break">{paperTitle}</h5>
            <div className="text-muted small d-flex flex-wrap align-items-center gap-2 mt-1">
              <span>Question {currentQIndex + 1} of {questions.length} | Total Marks: {totalMarks}</span>
              {currentQ?.subjectName && (
                <span className="badge bg-primary-subtle text-primary text-wrap text-start">
                  {currentQ.subjectName}
                </span>
              )}
            </div>
          </div>

          <div className="exam-header-actions d-flex flex-wrap align-items-center gap-2 gap-md-3">
            {/* Save Status Indicator */}
            <span className="small text-muted" role="status">{savingStatus}</span>

            {/* Synchronized Timer */}
            <div className={`timer-box d-flex align-items-center gap-2 ${!isUrgent ? 'timer-normal' : ''}`}>
              <Clock size={20} />
              <span>{formatTimer(remainingSeconds)}</span>
            </div>

            {/* Submit Button */}
            <button
              type="button"
              className="btn btn-primary-custom d-flex align-items-center gap-1 btn-sm px-3"
              onClick={openSubmitModal}
              disabled={!canInteract || submitting}
            >
              <Send size={15} /> Finish & Submit
            </button>

            {proctoring.enabled && <ExamProctoringControls proctoring={proctoring} />}
          </div>
        </div>
        {deadline && <ExamWarnings warnings={proctoring.warnings} />}
        {proctoring.enabled && <ExamProctoringNotices proctoring={proctoring} />}
      </header>

      {/* Main Examination Body */}
      <div className="container-fluid py-4 flex-grow-1">
        <div className={`exam-workspace${canInteract ? ' exam-workspace-active' : ''}`}>
          {/* Active Question Panel */}
          <div className="exam-question-panel">
            <AlertMessage message={error} onClose={() => setError('')} />

            {deadline && !proctoring.enabled && (
              <div className="card custom-card p-3">
                <h6 className="fw-bold">Set up exam proctoring</h6>
                <p className="small text-muted mb-2">Allow camera and microphone access, then enter fullscreen to open your questions.</p>
                <ExamDeviceSetup onReady={() => admitAttempt(attemptId)} onDeviceDenied={returnToStart} resume />
              </div>
            )}

            {proctoring.enabled && proctoring.extendedDisplay && (
              <div className="card custom-card p-4" role="status">
                <h6 className="fw-bold mb-2">Use one display to continue</h6>
                <p className="mb-0">Disconnect or disable your extra displays. The timer is still running.</p>
              </div>
            )}

            {proctoring.enabled && !proctoring.extendedDisplay && !proctoring.fullscreen && (
              <div className="card custom-card p-4" role="status">
                <h6 className="fw-bold mb-2">Return to fullscreen to continue</h6>
                <p className="mb-0">Close Split View if it’s open, then use <strong>Enter fullscreen</strong> in the exam header. The timer is still running.</p>
              </div>
            )}

            {currentQ && canInteract ? (
              <div className="card custom-card p-4 p-md-5 mb-4 shadow-sm">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <span className="badge bg-primary-subtle text-primary fw-bold px-3 py-2 rounded-pill">
                      Question #{currentQIndex + 1}
                    </span>
                    {currentQ.subjectName && (
                      <span className="badge bg-info-subtle text-info border text-wrap text-start text-break">
                        Subject: {currentQ.subjectName}
                      </span>
                    )}
                    {currentQ.paperTitle && (
                      <span className="badge bg-light text-muted border d-none d-sm-inline text-wrap text-start text-break">
                        Paper: {currentQ.paperTitle}
                      </span>
                    )}
                  </div>
                  <div className="d-flex align-items-center gap-2">
                    <span className="badge bg-light text-dark border">
                      {currentQ.marks} Mark{currentQ.marks > 1 ? 's' : ''}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-sm d-flex align-items-center gap-1 ${
                        flagged[String(currentQ._id)] ? 'btn-warning' : 'btn-outline-custom'
                      }`}
                      onClick={handleToggleFlag}
                      title="Mark for review"
                    >
                      <Flag size={14} />
                      <span className="d-none d-sm-inline">
                        {flagged[String(currentQ._id)] ? 'Flagged' : 'Flag'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Question Statement */}
                <h5 className="fw-semibold text-dark mb-4 lh-base">
                  {currentQ.questionText}
                </h5>

                {isFillIn ? (
                  <div className="mb-4">
                    <label htmlFor="exam-text-answer" className="form-label fw-semibold">Your answer</label>
                    <input
                      key={currentQ._id}
                      id="exam-text-answer"
                      type="text"
                      className="form-control"
                      value={answers[String(currentQ._id)] ?? ''}
                      onChange={(event) => handleAnswerChange(event.target.value)}
                      maxLength={500}
                      autoComplete="off"
                      disabled={submitting}
                    />
                  </div>
                ) : (
                  <div className="d-flex flex-column gap-3 mb-4">
                    {currentQ.options?.map((opt, optIdx) => {
                      const isSelected = answers[String(currentQ._id)] === optIdx;

                      return (
                        <div
                          key={optIdx}
                          className={`option-card d-flex align-items-center gap-3 ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleAnswerChange(optIdx)}
                        >
                          <div className="form-check">
                            <input
                              className="form-check-input mt-0"
                              type="radio"
                              name={`q_${currentQ._id}`}
                              checked={isSelected}
                              onChange={() => handleAnswerChange(optIdx)}
                              disabled={submitting}
                            />
                          </div>
                          <div className="d-flex align-items-center gap-2">
                            <span className="fw-bold text-muted" style={{ minWidth: 20 }}>
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <span className="text-dark">{opt}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Controls Bar */}
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 border-top">
                  <div>
                    {answers[String(currentQ._id)] !== undefined && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                        onClick={() => handleAnswerChange(undefined)}
                        disabled={submitting}
                      >
                        <RotateCcw size={14} /> {isFillIn ? 'Clear Answer' : 'Clear Selection'}
                      </button>
                    )}
                  </div>

                  <div className="d-flex gap-2 ms-auto">
                    <button
                      type="button"
                      className="btn btn-outline-custom d-flex align-items-center gap-1"
                      disabled={currentQIndex === 0}
                      onClick={() => selectQuestion(currentQIndex - 1)}
                    >
                      <ArrowLeft size={16} /> Previous
                    </button>

                    {currentQIndex < questions.length - 1 ? (
                      <button
                        type="button"
                        className="btn btn-primary-custom d-flex align-items-center gap-1"
                        onClick={() => selectQuestion(currentQIndex + 1)}
                      >
                        Next <ArrowRight size={16} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-success d-flex align-items-center gap-1"
                        onClick={openSubmitModal}
                      >
                        <Send size={16} /> Submit Exam
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Question Palette Sidebar */}
          {canInteract && <aside className="exam-sidebar" aria-label="Exam navigation">
            <div className="card custom-card p-4">
              <h6 className="fw-bold mb-3">Question Navigation Palette</h6>

              {/* Status Legend */}
              <div className="d-flex flex-wrap gap-2 mb-3 text-muted" style={{ fontSize: '0.75rem' }}>
                <span className="d-flex align-items-center gap-1">
                  <span className="d-inline-block rounded-circle bg-success" style={{ width: 10, height: 10 }}></span>
                  Answered ({answeredCount})
                </span>
                <span className="d-flex align-items-center gap-1">
                  <span className="d-inline-block rounded-circle bg-white border" style={{ width: 10, height: 10 }}></span>
                  Unanswered ({unansweredCount})
                </span>
                <span className="d-flex align-items-center gap-1">
                  <span className="d-inline-block rounded-circle bg-warning" style={{ width: 10, height: 10 }}></span>
                  Flagged
                </span>
              </div>

              {/* Subject Sections Filter (if multiple papers) */}
              {papers.length > 1 && (
                <div className="mb-3 p-2 bg-light rounded border">
                  <div className="text-muted fw-semibold mb-2" style={{ fontSize: '0.72rem', textTransform: 'uppercase' }}>
                    Subjects / Sections:
                  </div>
                  <div className="d-flex flex-wrap gap-1">
                    <button
                      type="button"
                      className={`btn btn-xs py-1 px-2 rounded-pill ${selectedSection === 'all' ? 'btn-primary' : 'btn-outline-secondary'}`}
                      style={{ fontSize: '0.75rem' }}
                      onClick={() => {
                        if (acceptsExamInput()) setSelectedSection('all');
                      }}
                    >
                      All ({questions.length})
                    </button>
                    {papers.map((p) => {
                      const pCount = questions.filter(
                        (q) => String(q.paperId) === String(p._id) || q.paperTitle === p.title
                      ).length;
                      return (
                        <button
                          key={p._id}
                          type="button"
                          className={`btn btn-xs py-1 px-2 rounded-pill ${selectedSection === p.title ? 'btn-primary' : 'btn-outline-secondary'}`}
                          style={{ fontSize: '0.75rem' }}
                          onClick={() => {
                            if (!acceptsExamInput()) return;
                            setSelectedSection(p.title);
                            const firstIdx = questions.findIndex(
                              (q) => String(q.paperId) === String(p._id) || q.paperTitle === p.title
                            );
                            if (firstIdx !== -1) setCurrentQIndex(firstIdx);
                          }}
                        >
                          {p.subjectName || p.title} ({pCount})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Grid of question buttons */}
              <div className="d-flex flex-wrap gap-2 mb-4">
                {questions.map((q, idx) => {
                  const isAnswered = hasAnswer(answers[String(q._id)]);
                  const isCurrent = currentQIndex === idx;
                  const isFlagged = flagged[String(q._id)];
                  const isMatchedSection =
                    selectedSection === 'all' ||
                    String(q.paperId) === String(selectedSection) ||
                    q.paperTitle === selectedSection;

                  if (!isMatchedSection) return null;

                  let btnClass = 'question-nav-btn';
                  if (isAnswered) btnClass += ' answered';
                  if (isFlagged) btnClass += ' flagged';
                  if (isCurrent) btnClass += ' active';

                  return (
                    <button
                      key={q._id || idx}
                      type="button"
                      className={btnClass}
                      onClick={() => selectQuestion(idx)}
                      title={`Go to Question #${idx + 1}${q.subjectName ? ` - ${q.subjectName}` : ''}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {/* Bottom Submit */}
              <button
                type="button"
                className="btn btn-primary-custom w-100 py-2 d-flex align-items-center justify-content-center gap-2"
                onClick={openSubmitModal}
              >
                <Send size={16} /> Finish Examination
              </button>
            </div>
          </aside>}
        </div>
      </div>

      {proctoring.enabled && (
        <video ref={proctoring.videoRef} autoPlay muted playsInline className="exam-proctoring-video" aria-hidden="true" />
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && canInteract && (
        <div className="modal show d-block" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content border-0 shadow">
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Submit Examination</h5>
                <button type="button" className="btn-close" onClick={() => setShowSubmitModal(false)}></button>
              </div>
              <div className="modal-body p-4 text-center">
                <div className="d-inline-flex p-3 rounded-circle bg-primary-subtle text-primary mb-3">
                  <CheckCircle2 size={40} />
                </div>
                <h5 className="fw-bold text-dark">Are you sure you want to finish?</h5>
                <p className="text-muted small mb-3">
                  Once submitted, your answers will be graded by the server and your score recorded.
                </p>

                <div className="d-flex justify-content-center gap-3 p-3 bg-light rounded-3 mb-3">
                  <div>
                    <div className="fs-5 fw-bold text-success">{answeredCount}</div>
                    <div className="small text-muted">Answered</div>
                  </div>
                  <div className="border-end"></div>
                  <div>
                    <div className="fs-5 fw-bold text-danger">{unansweredCount}</div>
                    <div className="small text-muted">Unanswered</div>
                  </div>
                </div>

                {unansweredCount > 0 && (
                  <div className="alert alert-warning small py-2 mb-0 d-flex align-items-center gap-2 text-start">
                    <AlertTriangle size={16} className="text-warning flex-shrink-0" />
                    <span>You still have {unansweredCount} unanswered questions.</span>
                  </div>
                )}
              </div>

              <div className="modal-footer justify-content-center">
                <button type="button" className="btn btn-light" onClick={() => setShowSubmitModal(false)}>
                  Return to Questions
                </button>
                <button
                  type="button"
                  className="btn btn-primary-custom"
                  onClick={() => {
                    if (acceptsExamInput()) void handleSubmitExam();
                  }}
                  disabled={submitting}
                >
                  {submitting ? 'Submitting & Evaluating...' : 'Confirm Submission'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default function ExamRunner() {
  const { attemptId } = useParams();
  return <ActiveExam key={attemptId} attemptId={attemptId} />;
}
