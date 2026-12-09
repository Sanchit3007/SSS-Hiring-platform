import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import LoadingSpinner from '../../components/LoadingSpinner';
import AlertMessage from '../../components/AlertMessage';
import {
  BookOpen,
  FileText,
  Briefcase,
  ChartNoAxesColumnIncreasing,
  Layers,
  Users,
  PlusCircle,
  ArrowRight,
} from 'lucide-react';

const recruitmentWorkflow = [
  { title: 'Define subjects', detail: 'Organize assessments by topic.', to: '/admin/subjects', icon: BookOpen },
  { title: 'Author & publish papers', detail: 'Prepare questions, marks, and time limits.', to: '/admin/question-papers', icon: FileText },
  { title: 'Launch a recruitment drive', detail: 'Set up the exam and share the access code.', to: '/admin/drives/create', icon: Briefcase },
  { title: 'Evaluate & shortlist', detail: 'Review scores and advance candidates.', to: '/admin/candidates', icon: Users },
];

const AdminDashboard = () => {
  const [stats, setStats] = useState({
    subjectsCount: 0,
    papersCount: 0,
    drivesCount: 0,
    candidatesCount: 0,
  });
  const [recentDrives, setRecentDrives] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const [subjectsRes, papersRes, drivesRes] = await Promise.all([
        axiosClient.get('/subjects', { params: { limit: 1 } }),
        axiosClient.get('/question-papers', { params: { limit: 1 } }),
        axiosClient.get('/drives', { params: { limit: 5 } }),
      ]);

      setStats({
        subjectsCount: subjectsRes.data.pagination?.total || 0,
        papersCount: papersRes.data.pagination?.total || 0,
        drivesCount: drivesRes.data.pagination?.total || 0,
        candidatesCount: drivesRes.data.drives?.reduce((sum, d) => sum + (d.stats?.registeredCandidates || 0), 0) || 0,
      });

      setRecentDrives(drivesRes.data.drives || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load recruitment dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  if (loading) return <LoadingSpinner text="Loading recruitment management dashboard..." />;

  return (
    <div className="container py-4">
      {/* Header */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-3">
        <div>
          <h2 className="fw-bold mb-1">Recruiter Dashboard</h2>
          <p className="text-muted small mb-0">Manage subject assessments, recruitment drives, examinations, and candidate shortlisting</p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/admin/question-papers/create" className="btn btn-outline-custom d-flex align-items-center gap-1">
            <PlusCircle size={16} /> New Question Paper
          </Link>
          <Link to="/admin/drives/create" className="btn btn-primary-custom d-flex align-items-center gap-1">
            <PlusCircle size={16} /> Create Recruitment Drive
          </Link>
        </div>
      </div>

      <AlertMessage message={error} onClose={() => setError('')} />

      {/* Metric Cards */}
      <div className="row g-3 mb-4">
        <div className="col-sm-6 col-lg-3">
          <div className="stats-card">
            <div className="stats-icon-wrapper bg-primary-subtle text-primary">
              <BookOpen size={24} />
            </div>
            <div>
              <div className="text-muted small">Subjects</div>
              <div className="fs-4 fw-bold">{stats.subjectsCount}</div>
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-lg-3">
          <div className="stats-card">
            <div className="stats-icon-wrapper bg-info-subtle text-info">
              <FileText size={24} />
            </div>
            <div>
              <div className="text-muted small">Question Papers</div>
              <div className="fs-4 fw-bold">{stats.papersCount}</div>
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-lg-3">
          <div className="stats-card">
            <div className="stats-icon-wrapper bg-warning-subtle text-warning">
              <Briefcase size={24} />
            </div>
            <div>
              <div className="text-muted small">Recruitment Drives</div>
              <div className="fs-4 fw-bold">{stats.drivesCount}</div>
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-lg-3">
          <div className="stats-card">
            <div className="stats-icon-wrapper bg-success-subtle text-success">
              <Users size={24} />
            </div>
            <div>
              <div className="text-muted small">Total Candidates</div>
              <div className="fs-4 fw-bold">{stats.candidatesCount}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Launch & Recent Drives */}
      <div className="row g-4">
        <div className="col-lg-8">
          <section className="card custom-card overflow-hidden" aria-labelledby="dashboard-drives-heading">
            <div className="card-header card-header-clean d-flex flex-wrap justify-content-between align-items-center gap-2 px-3 py-3">
              <h3 className="h6 fw-semibold mb-0 d-flex align-items-center gap-2" id="dashboard-drives-heading">
                <Briefcase size={18} className="text-primary flex-shrink-0" aria-hidden="true" />
                Active Recruitment Drives
              </h3>
              <Link to="/admin/drives" className="d-inline-flex align-items-center gap-1 text-primary small text-decoration-none fw-semibold">
                View all drives <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            <div className="card-body p-0">
              {recentDrives.length === 0 ? (
                <div className="text-center py-5 text-muted small">
                  No recruitment drives created yet.{' '}
                  <Link to="/admin/drives/create" className="text-primary">
                    Create your first drive
                  </Link>
                  .
                </div>
              ) : (
                <ul className="list-group list-group-flush dashboard-drive-list" role="list">
                  {recentDrives.map((drive) => (
                    <li key={drive._id} className="list-group-item dashboard-drive-row px-3 py-3">
                      <div className="dashboard-drive-details">
                        <h4 className="h6 fw-semibold text-dark mb-1">{drive.name}</h4>
                        <div className="d-flex flex-wrap align-items-center gap-2 small mb-2">
                          <span className="text-muted">{drive.jobTitle}</span>
                          <span className={`badge-custom badge-${drive.status} py-1`}>{drive.status}</span>
                          <code className="badge bg-light text-dark text-wrap text-start border">
                            <span className="visually-hidden">Drive code </span>{drive.driveCode}
                          </code>
                        </div>
                        <dl className="dashboard-drive-metrics d-flex flex-wrap gap-2 small mb-0">
                          <div>
                            <dt>Candidates</dt>
                            <dd>{drive.stats?.registeredCandidates || 0}</dd>
                          </div>
                          <div>
                            <dt>Attempts</dt>
                            <dd>{drive.stats?.totalAttempts || 0}</dd>
                          </div>
                          <div>
                            <dt>Shortlisted</dt>
                            <dd className="text-primary">{drive.stats?.shortlistedCandidates || 0}</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="d-flex flex-wrap gap-2">
                        <Link to={`/admin/results/${drive._id}`} className="btn btn-sm btn-outline-custom d-inline-flex align-items-center gap-1 px-2 py-1" aria-label={`Results for ${drive.name}`}>
                          <ChartNoAxesColumnIncreasing size={14} aria-hidden="true" /> Results
                        </Link>
                        <Link to={`/admin/candidates?driveId=${drive._id}`} className="btn btn-sm btn-primary-custom d-inline-flex align-items-center gap-1 px-2 py-1" aria-label={`Pipeline for ${drive.name}`}>
                          <Layers size={14} aria-hidden="true" /> Pipeline
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        <div className="col-lg-4">
          <nav className="card custom-card overflow-hidden" aria-labelledby="recruitment-workflow-heading">
            <div className="card-header card-header-clean px-3 py-3">
              <h3 className="h6 fw-semibold mb-0" id="recruitment-workflow-heading">Recruitment Workflow</h3>
            </div>
            <ol className="recruitment-workflow list-unstyled mb-0" role="list">
              {recruitmentWorkflow.map(({ title, detail, to, icon: Icon }) => (
                <li key={to}>
                  <Link to={to} className="recruitment-workflow-link text-decoration-none px-3 py-2">
                    <span className="recruitment-workflow-icon rounded-2" aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <span>
                      <span className="d-block fw-semibold">{title}</span>
                      <span className="d-block small text-muted">{detail}</span>
                    </span>
                    <ArrowRight size={15} className="text-secondary" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
