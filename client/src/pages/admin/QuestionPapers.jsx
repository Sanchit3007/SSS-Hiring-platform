import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import LoadingSpinner from '../../components/LoadingSpinner';
import AlertMessage from '../../components/AlertMessage';
import {
  Plus,
  Search,
  Eye,
  Edit2,
  Upload,
  CheckCircle,
  Archive,
  Clock,
} from 'lucide-react';

const difficultyColors = { Easy: 'success', Medium: 'warning', Hard: 'danger' };

const QuestionPapers = () => {
  const [papers, setPapers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchPapers = async () => {
    try {
      setLoading(true);
      const res = await axiosClient.get('/question-papers', {
        params: { search, status: statusFilter },
      });
      if (res.data.success) {
        setPapers(res.data.papers);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch question papers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPapers();
  }, [statusFilter]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchPapers();
  };

  const handlePublish = async (paperId) => {
    try {
      setError('');
      const res = await axiosClient.patch(`/question-papers/${paperId}/publish`);
      if (res.data.success) {
        setSuccess('Question paper published successfully and is now ready for recruitment drives');
        fetchPapers();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to publish paper. Ensure it has at least 1 valid question.');
    }
  };

  const handleArchive = async (paperId) => {
    try {
      setError('');
      const res = await axiosClient.patch(`/question-papers/${paperId}/archive`);
      if (res.data.success) {
        setSuccess('Question paper moved to archive');
        fetchPapers();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to archive paper');
    }
  };

  return (
    <div className="container py-4">
      {/* Header */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-3">
        <div>
          <h2 className="fw-bold mb-1">Question Papers</h2>
          <p className="text-muted small mb-0">Create and publish subject-wise assessments</p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/admin/question-papers/create" className="btn btn-primary-custom d-flex align-items-center gap-2">
            <Plus size={18} aria-hidden="true" /> Create Question Paper
          </Link>
          <Link to="/admin/question-papers/import" className="btn btn-outline-custom d-flex align-items-center gap-2">
            <Upload size={18} aria-hidden="true" /> Upload PDF
          </Link>
        </div>
      </div>

      <AlertMessage message={error} onClose={() => setError('')} type="danger" />
      <AlertMessage message={success} onClose={() => setSuccess('')} type="success" />

      {/* Filters */}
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
                placeholder="Search question papers by title..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="col-md-4 col-lg-3">
            <select
              className="form-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div className="col-auto">
            <button type="submit" className="btn btn-outline-custom">
              Search
            </button>
          </div>
        </form>
      </div>

      {/* Papers Table */}
      <div className="card custom-card overflow-hidden">
        {loading ? (
          <LoadingSpinner text="Loading question papers..." />
        ) : papers.length === 0 ? (
          <div className="text-center py-5 text-muted small">
            No question papers found.{' '}
            <Link to="/admin/question-papers/create" className="text-primary">
              Create your first question paper
            </Link>
            .
          </div>
        ) : (
          <div className="table-responsive question-papers-table-scroll" role="region" aria-label="Question papers table" tabIndex={0}>
            <table className="table table-hover align-middle mb-0 question-papers-table">
              <thead className="table-light">
                <tr>
                  <th scope="col" className="question-papers-title">Paper Title</th>
                  <th scope="col" className="question-papers-subject">Subject</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Questions &amp; Marks</th>
                  <th scope="col">Difficulty</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {papers.map((p) => {
                  const difficultyColor = difficultyColors[p.difficulty] || 'secondary';
                  return (
                    <tr key={p._id}>
                      <th scope="row" className="fw-normal">
                        <div className="fw-semibold text-dark">{p.title}</div>
                        <div className="text-muted small">Version {p.version || 1}</div>
                      </th>
                      <td>
                        <span className="badge bg-body-secondary text-body-secondary text-wrap text-start fw-medium lh-sm">
                          {p.subject?.name || 'Unassigned'}
                        </span>
                      </td>
                      <td className="small text-muted text-nowrap">
                        <span className="d-inline-flex align-items-center gap-1">
                          <Clock size={14} aria-hidden="true" /> {p.duration} min
                        </span>
                      </td>
                      <td className="text-nowrap">
                        <div><strong>{p.questionCount}</strong> questions</div>
                        <div className="text-muted small">{p.totalMarks} marks</div>
                      </td>
                      <td>
                        <span className={`badge bg-${difficultyColor}-subtle text-${difficultyColor}-emphasis`}>
                          {p.difficulty}
                        </span>
                      </td>
                      <td>
                        <span className={`badge-custom badge-${p.status}`}>
                          {p.status}
                        </span>
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex gap-1 question-paper-actions">
                          <Link
                            to={`/admin/question-papers/preview/${p._id}`}
                            className="btn btn-sm btn-outline-custom"
                            aria-label={`Preview ${p.title}`}
                          >
                            <Eye size={15} aria-hidden="true" /> Preview
                          </Link>
                          {p.status === 'draft' && (
                            <>
                              <Link
                                to={`/admin/question-papers/edit/${p._id}`}
                                className="btn btn-sm btn-outline-custom"
                                title="Edit Paper"
                                aria-label={`Edit ${p.title}`}
                              >
                                <Edit2 size={15} aria-hidden="true" />
                              </Link>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-success"
                                title="Publish Paper"
                                aria-label={`Publish ${p.title}`}
                                onClick={() => handlePublish(p._id)}
                              >
                                <CheckCircle size={15} aria-hidden="true" />
                              </button>
                            </>
                          )}
                          {p.status === 'published' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              title="Archive Paper"
                              aria-label={`Archive ${p.title}`}
                              onClick={() => handleArchive(p._id)}
                            >
                              <Archive size={15} aria-hidden="true" />
                            </button>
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
    </div>
  );
};

export default QuestionPapers;
