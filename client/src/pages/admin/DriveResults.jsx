import React, { useState, useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import LoadingSpinner from '../../components/LoadingSpinner';
import AlertMessage from '../../components/AlertMessage';
import ProctoringReview from '../../components/ProctoringReview';
import {
  ArrowLeft,
  Search,
  CheckCircle,
  XCircle,
  Eye,
  ShieldAlert,
} from 'lucide-react';

const submittedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const reviewTabs = [
  { id: 'answers', label: 'Answer sheet' },
  { id: 'proctoring', label: 'Proctoring' },
];

const DriveResults = () => {
  const { driveId } = useParams();
  const [drive, setDrive] = useState(null);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [isPassedFilter, setIsPassedFilter] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Attempt Inspection Modal
  const [inspectAttempt, setInspectAttempt] = useState(null);
  const [inspectingId, setInspectingId] = useState(null);
  const [reviewTab, setReviewTab] = useState('answers');
  const dialogRef = useRef(null);
  const reviewBodyRef = useRef(null);
  const inspectTriggerRef = useRef(null);

  // Shortlisting state
  const [shortlistingStudentId, setShortlistingStudentId] = useState(null);

  const fetchResults = async () => {
    try {
      setLoading(true);
      const res = await axiosClient.get(`/results/drive/${driveId}`, {
        params: { search, isPassed: isPassedFilter },
      });
      if (res.data.success) {
        setDrive(res.data.drive);
        setResults(res.data.results);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch examination results');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchResults();
  }, [driveId, isPassedFilter]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!inspectAttempt || !dialog) return;
    dialog.showModal();
    dialog.querySelector('[role="tab"][aria-selected="true"]')?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, [inspectAttempt]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchResults();
  };

  const handleShortlist = async (studentId) => {
    try {
      setShortlistingStudentId(studentId);
      setError('');
      const res = await axiosClient.post('/candidates/shortlist', {
        driveId,
        studentId,
        nextStage: 'Group Discussion (GD)',
        reason: 'Qualified examination assessment',
      });
      if (res.data.success) {
        setSuccess('Candidate shortlisted successfully and advanced to Group Discussion (GD)');
        fetchResults();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to shortlist candidate');
    } finally {
      setShortlistingStudentId(null);
    }
  };

  const handleInspectAttempt = async (attemptId) => {
    try {
      setInspectingId(attemptId);
      setError('');
      const res = await axiosClient.get(`/results/attempt/${attemptId}`);
      if (res.data.success) {
        setReviewTab('answers');
        setInspectAttempt({ ...res.data.attempt, questionResults: res.data.questionResults });
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load attempt details');
    } finally {
      setInspectingId(null);
    }
  };

  const openReviewTab = (tab) => {
    if (tab === reviewTab) return;
    setReviewTab(tab);
    if (reviewBodyRef.current) reviewBodyRef.current.scrollTop = 0;
  };

  const handleReviewTabKey = (event, index) => {
    const last = reviewTabs.length - 1;
    const shortcuts = { ArrowLeft: index === 0 ? last : index - 1, ArrowRight: index === last ? 0 : index + 1, Home: 0, End: last };
    const next = reviewTabs[shortcuts[event.key]];
    if (!next) return;
    event.preventDefault();
    openReviewTab(next.id);
    dialogRef.current?.querySelector(`#exam-review-tab-${next.id}`)?.focus();
  };

  if (loading && !drive) return <LoadingSpinner text="Loading exam results..." />;

  const warningCount = inspectAttempt?.proctoringWarnings?.length || 0;
  const warningSubmission = inspectAttempt?.submissionReason === 'proctoring-warning-limit';

  return (
    <div className="container py-4">
      {/* Header */}
      <div className="mb-4">
        <Link to="/admin/drives" className="text-decoration-none text-muted small d-inline-flex align-items-center gap-1 mb-2">
          <ArrowLeft size={16} /> Back to Recruitment Drives
        </Link>
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div>
            <h2 className="fw-bold mb-1">Examination Results: {drive?.name}</h2>
            <p className="text-muted small mb-0">Evaluate candidate test scores, passing thresholds, and initiate round shortlisting</p>
          </div>
          <Link to={`/admin/candidates?driveId=${driveId}`} className="btn btn-primary-custom btn-sm">
            Open Candidate Pipeline &rarr;
          </Link>
        </div>
      </div>

      <AlertMessage message={error} onClose={() => setError('')} type="danger" />
      <AlertMessage message={success} onClose={() => setSuccess('')} type="success" />

      {/* Filter and Search */}
      <div className="card custom-card p-3 mb-4">
        <form onSubmit={handleSearch} className="row g-2 align-items-center">
          <div className="col-md-6 col-lg-5">
            <div className="input-group">
              <span className="input-group-text bg-light border-end-0">
                <Search size={16} className="text-muted" />
              </span>
              <input
                type="text"
                className="form-control border-start-0"
                placeholder="Search candidate name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="col-md-4 col-lg-3">
            <select
              className="form-select"
              value={isPassedFilter}
              onChange={(e) => setIsPassedFilter(e.target.value)}
            >
              <option value="">All Candidates</option>
              <option value="true">Passed Only</option>
              <option value="false">Failed Only</option>
            </select>
          </div>
          <div className="col-auto">
            <button type="submit" className="btn btn-outline-custom">
              Search
            </button>
          </div>
        </form>
      </div>

      {/* Results Table */}
      <div className="card custom-card overflow-hidden">
        {results.length === 0 ? (
          <div className="text-center py-5 text-muted small">No examination attempts recorded for this drive yet.</div>
        ) : (
          <div className="table-responsive" role="region" aria-label="Examination results" tabIndex={0}>
            <table className="table table-sm table-hover align-middle mb-0 exam-results-table">
              <thead className="table-light">
                <tr>
                  <th scope="col" className="px-3">Candidate</th>
                  <th scope="col">Score</th>
                  <th scope="col">Result</th>
                  <th scope="col">Submission</th>
                  <th scope="col">Round</th>
                  <th scope="col">Submitted</th>
                  <th scope="col" className="text-end px-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {results.map((att) => {
                  const student = att.student;
                  const isShortlisted = att.candidateProgress?.overallStatus === 'shortlisted';

                  return (
                    <tr key={att._id}>
                      <td className="px-3 text-break">
                        <div className="fw-semibold text-dark">{student?.name}</div>
                        <div className="text-muted small">{student?.email}</div>
                      </td>
                      <td className="text-nowrap">
                        <div className="fw-semibold text-dark">
                          {att.score} / {att.totalMarks}
                        </div>
                        <div className="text-muted small">{att.percentage}%</div>
                      </td>
                      <td>
                        <span className={`badge-custom badge-${att.isPassed ? 'passed' : 'rejected'}`}>
                          {att.isPassed ? <CheckCircle size={13} /> : <XCircle size={13} />}
                          {att.isPassed ? 'Passed' : 'Failed'}
                        </span>
                      </td>
                      <td>
                        <span className="badge bg-light text-dark border">
                          {att.submissionStatus}
                        </span>
                      </td>
                      <td>
                        <span className="badge bg-primary-subtle text-primary">
                          {att.candidateProgress?.currentStage || 'Examination'}
                        </span>
                      </td>
                      <td className="text-muted small text-nowrap">
                        {att.submittedAt ? (
                          <time dateTime={att.submittedAt} title={new Date(att.submittedAt).toLocaleString()}>
                            {submittedDate.format(new Date(att.submittedAt))}
                          </time>
                        ) : '—'}
                      </td>
                      <td className="text-end px-3">
                        <div className="d-inline-flex align-items-center gap-2 text-nowrap">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-custom exam-result-action"
                            aria-label={`Inspect ${student?.name || 'attempt'}`}
                            aria-haspopup="dialog"
                            aria-busy={inspectingId === att._id}
                            disabled={Boolean(inspectingId)}
                            onClick={(event) => {
                              inspectTriggerRef.current = event.currentTarget;
                              handleInspectAttempt(att._id);
                            }}
                          >
                            {inspectingId === att._id ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                            Inspect
                          </button>
                          {!isShortlisted ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary exam-result-action"
                              aria-busy={shortlistingStudentId === student?._id}
                              disabled={shortlistingStudentId === student?._id}
                              onClick={() => handleShortlist(student?._id)}
                            >
                              Shortlist
                            </button>
                          ) : (
                            <span className="badge-custom badge-shortlisted">
                              Shortlisted
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspect Attempt Modal */}
      {inspectAttempt && (
        <dialog ref={dialogRef} className="exam-review-dialog border-0 rounded-3 shadow p-0" aria-labelledby="exam-review-title"
          onClose={() => {
            setInspectAttempt(null);
            inspectTriggerRef.current?.focus();
          }}>
          <div className="modal-content border-0 shadow">
            <div className="modal-header exam-review-header align-items-start">
              <div>
                <h5 id="exam-review-title" className="modal-title fw-bold text-break">{inspectAttempt.student?.name || 'Candidate'} <span className="fw-normal text-muted">· Exam review</span></h5>
                <div className="d-flex flex-wrap gap-2 align-items-center text-muted small mt-1">
                  <span>Score <strong className="text-dark">{inspectAttempt.score}/{inspectAttempt.totalMarks}</strong> ({inspectAttempt.percentage}%)</span>
                  <span className={`badge-custom badge-${inspectAttempt.isPassed ? 'passed' : 'rejected'}`}>{inspectAttempt.isPassed ? 'Passed' : 'Failed'}</span>
                  {warningSubmission && (
                    <span className="exam-review-submission d-inline-flex gap-1 align-items-center rounded-2 bg-warning-subtle text-warning-emphasis px-2 py-1 fw-semibold">
                      <ShieldAlert size={15} aria-hidden="true" /> Auto-submitted after 3 warnings
                    </span>
                  )}
                </div>
              </div>
              <button type="button" className="btn-close" aria-label="Close exam review" onClick={() => dialogRef.current.close()} />
            </div>

            <div className="nav nav-tabs exam-review-tabs px-3 px-sm-4 gap-2" role="tablist" aria-label="Exam review sections">
              {reviewTabs.map((tab, index) => (
                <button type="button" role="tab" key={tab.id} id={`exam-review-tab-${tab.id}`} aria-controls={`exam-review-panel-${tab.id}`}
                  aria-selected={reviewTab === tab.id} tabIndex={reviewTab === tab.id ? 0 : -1}
                  className={`nav-link fw-semibold${reviewTab === tab.id ? ' active' : ''}`}
                  onClick={() => openReviewTab(tab.id)} onKeyDown={(event) => handleReviewTabKey(event, index)}>
                  {tab.label}
                  {tab.id === 'proctoring' && warningCount > 0 && (
                    <span className="badge rounded-pill bg-warning-subtle text-warning-emphasis ms-2">{warningCount}<span className="visually-hidden"> warnings</span></span>
                  )}
                </button>
              ))}
            </div>

            <div ref={reviewBodyRef} className="modal-body p-3 p-sm-4">
              <div role="tabpanel" id="exam-review-panel-proctoring" aria-labelledby="exam-review-tab-proctoring" tabIndex={0} hidden={reviewTab !== 'proctoring'}>
                <ProctoringReview attempt={inspectAttempt} />
              </div>
              <div role="tabpanel" id="exam-review-panel-answers" aria-labelledby="exam-review-tab-answers" tabIndex={0} hidden={reviewTab !== 'answers'}>
                <div className="d-flex flex-column gap-3">
                  {!inspectAttempt.paperSnapshot?.questions?.length && <p className="small text-muted mb-0">No questions are available for this attempt.</p>}
                  {inspectAttempt.paperSnapshot?.questions?.map((q, idx) => {
                    const studentAns = inspectAttempt.answers?.find(
                      (a) => String(a.questionId) === String(q._id)
                    );
                    const selectedOpt = studentAns?.selectedOption;
                    const evaluation = inspectAttempt.questionResults?.[idx];
                    const isCorrect = evaluation?.status === 'correct';
                    const marksAwarded = evaluation?.marksAwarded ?? 0;

                    return (
                      <div key={q._id || idx} className="p-3 border rounded-3 bg-light">
                        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                          <div className="text-break">
                            <h6 className="fw-semibold mb-1">
                              Q{idx + 1}. {q.questionText}
                            </h6>
                            <div className="d-flex flex-wrap gap-2">
                              {q.subjectName && (
                                <span className="badge bg-info-subtle text-info border text-wrap text-start" style={{ fontSize: '0.72rem' }}>
                                  Subject: {q.subjectName}
                                </span>
                              )}
                              {q.paperTitle && (
                                <span className="badge bg-light text-muted border text-wrap text-start" style={{ fontSize: '0.72rem' }}>
                                  Paper: {q.paperTitle}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className={`badge ${isCorrect ? 'bg-success' : evaluation?.status === 'unanswered' ? 'bg-secondary' : 'bg-danger'}`}>
                            {marksAwarded > 0 ? '+' : ''}{marksAwarded} Marks
                          </span>
                        </div>

                        {q.questionType === 'fill-in-the-blank' ? (
                          <dl className="small text-break mt-3 mb-0">
                            <dt>Student answer</dt>
                            <dd>{studentAns?.textAnswer || 'Unanswered'}</dd>
                            <dt>Accepted answers</dt>
                            <dd className="mb-0">
                              <ul className="mb-0">
                                {q.acceptedAnswers?.map((answer, index) => <li key={index}>{answer}</li>)}
                              </ul>
                            </dd>
                          </dl>
                        ) : (
                          <div className="row g-2 my-2">
                            {q.options?.map((opt, optIdx) => {
                              const isChosenByStudent = selectedOpt === optIdx;
                              const isAnswerKey = q.correctAnswer === optIdx;

                              let bgClass = 'bg-white';
                              if (isAnswerKey) bgClass = 'bg-success-subtle border-success text-success fw-bold';
                              else if (isChosenByStudent && !isAnswerKey) bgClass = 'bg-danger-subtle border-danger text-danger';

                              return (
                                <div key={optIdx} className="col-md-6">
                                  <div className={`p-2 px-3 rounded-2 border small d-flex flex-wrap justify-content-between align-items-center gap-1 ${bgClass}`}>
                                    <span className="text-break">{String.fromCharCode(65 + optIdx)}. {opt}</span>
                                    {isChosenByStudent && <span className="badge bg-secondary">Student Answer</span>}
                                    {isAnswerKey && !isChosenByStudent && <span className="badge bg-success">Correct Key</span>}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {q.explanation && (
                          <div className="small text-muted mt-2">
                            <strong>Explanation:</strong> {q.explanation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="modal-footer border-top px-3 py-2">
              <button type="button" className="btn btn-light" onClick={() => dialogRef.current.close()}>
                Close Review
              </button>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
};

export default DriveResults;
