import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import LoadingSpinner from '../../components/LoadingSpinner';
import AlertMessage from '../../components/AlertMessage';
import { CheckCircle2, XCircle, ArrowRight, Home } from 'lucide-react';

const ExamResult = () => {
  const { attemptId } = useParams();
  const [attempt, setAttempt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchResult = async () => {
      try {
        setLoading(true);
        setAttempt(null);
        setError('');
        const res = await axiosClient.get(`/exams/attempt/${attemptId}`);
        if (res.data.success) {
          setAttempt(res.data.result || res.data);
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to fetch examination score summary');
      } finally {
        setLoading(false);
      }
    };

    fetchResult();
  }, [attemptId]);

  if (loading) return <LoadingSpinner text="Computing assessment results..." />;

  const hasResult = Number.isFinite(attempt?.score) && Number.isFinite(attempt?.totalMarks)
    && Number.isFinite(attempt?.percentage) && typeof attempt?.isPassed === 'boolean';
  const isPassed = hasResult && attempt.isPassed;

  return (
    <div className="container py-5 text-center">
      <div className="row justify-content-center">
        <div className="col-lg-6 col-md-8">
          <div className="card custom-card p-3 p-sm-5 border-0 shadow-sm">
            <AlertMessage message={error} onClose={() => setError('')} />

            {hasResult && (
              <div className={`align-self-center d-inline-flex p-3 rounded-circle mb-3 ${isPassed ? 'bg-success-subtle text-success' : 'bg-danger-subtle text-danger'}`} aria-hidden="true">
                {isPassed ? <CheckCircle2 size={40} /> : <XCircle size={40} />}
              </div>
            )}

            <h3 className="fw-bold text-dark mb-1">
              {hasResult ? (isPassed ? 'Congratulations! You Passed' : 'Assessment Completed') : 'Result Unavailable'}
            </h3>
            <p className="text-muted small mb-4">
              {hasResult ? 'Your assessment has been graded.' : 'Open your exam history to check for a recorded score.'}
            </p>
            {attempt?.submissionReason === 'proctoring-warning-limit' && (
              <p className="alert alert-warning small" role="status">Your exam was automatically submitted after the third proctoring warning.</p>
            )}

            {hasResult && (
              <>
                {/* Score Metric Card */}
                <div className="p-3 bg-light rounded-3 border mb-4">
                  <div className="row g-3">
                    <div className="col-4">
                      <div className="fs-3 fw-bold text-dark">{attempt.score}</div>
                      <div className="text-muted small">Marks Earned</div>
                    </div>
                    <div className="col-4 border-start border-end">
                      <div className="fs-3 fw-bold text-dark">{attempt.totalMarks}</div>
                      <div className="text-muted small">Total Marks</div>
                    </div>
                    <div className="col-4">
                      <div className={`fs-3 fw-bold ${isPassed ? 'text-success' : 'text-danger'}`}>
                        {attempt.percentage}%
                      </div>
                      <div className="text-muted small">Percentage</div>
                    </div>
                  </div>
                </div>

                <div className="d-flex flex-column gap-2 mb-4">
                  <div className="d-flex justify-content-between p-2 px-3 bg-white rounded border small text-muted">
                    <span>Result Status:</span>
                    <span className={`badge-custom badge-${isPassed ? 'passed' : 'rejected'}`}>
                      {isPassed ? 'Qualified' : 'Did Not Qualify'}
                    </span>
                  </div>
                  <div className="d-flex justify-content-between p-2 px-3 bg-white rounded border small text-muted">
                    <span>Submission Mode:</span>
                    <span className="fw-medium text-dark">{attempt.submissionStatus === 'auto-submitted' ? 'Automatic' : 'Manual'}</span>
                  </div>
                  {attempt.submittedAt && (
                    <div className="d-flex justify-content-between p-2 px-3 bg-white rounded border small text-muted">
                      <span>Submitted At:</span>
                      <span className="fw-medium text-dark">{new Date(attempt.submittedAt).toLocaleString()}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="d-flex flex-wrap gap-2 justify-content-center">
              <Link to="/student/dashboard" className="btn btn-primary-custom d-flex align-items-center gap-2">
                <Home size={18} /> Candidate Dashboard
              </Link>
              <Link to="/student/history" className="btn btn-outline-custom d-flex align-items-center gap-2">
                View Full History <ArrowRight size={18} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExamResult;
