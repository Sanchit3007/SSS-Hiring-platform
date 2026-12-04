import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import LoadingSpinner from '../../components/LoadingSpinner';
import AlertMessage from '../../components/AlertMessage';
import { cleanNumberInput, toNumber, isEmptyNumber } from '../../utils/numberInput';
import {
  FileText,
  Plus,
  Trash2,
  CheckCircle,
  ArrowLeft,
  Save,
  HelpCircle,
  AlertCircle,
  Upload,
} from 'lucide-react';

const QuestionPaperEditor = ({ importPdf = false }) => {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();

  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(isEditing);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [converting, setConverting] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfImport, setPdfImport] = useState(null);
  const headingRef = useRef(null);
  const questionTypeDialog = useRef(null);
  const questionTypeTrigger = useRef(null);
  const focusNewQuestion = useRef(false);

  // Paper Form State
  const [formData, setFormData] = useState({
    title: '',
    subject: '',
    instructions: 'Read each question carefully before answering. Each correct answer carries marks as specified.',
    difficulty: 'Medium',
    duration: 30,
    passingMarks: 6,
    negativeMarking: {
      enabled: false,
      perQuestionPenalty: 0.5,
    },
    questions: [],
  });

  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        const subjectsRes = await axiosClient.get('/subjects', { params: { status: 'active', limit: 100 } });
        if (subjectsRes.data.success) {
          setSubjects(subjectsRes.data.subjects);
          if (!isEditing && !importPdf && subjectsRes.data.subjects.length > 0) {
            setFormData((prev) => ({ ...prev, subject: subjectsRes.data.subjects[0]._id }));
          }
        }

        if (isEditing) {
          const paperRes = await axiosClient.get(`/question-papers/${id}`);
          if (paperRes.data.success) {
            const paper = paperRes.data.paper;
            setFormData({
              title: paper.title,
              subject: paper.subject?._id || paper.subject,
              instructions: paper.instructions || '',
              difficulty: paper.difficulty || 'Medium',
              duration: paper.duration || 30,
              passingMarks: paper.passingMarks || 0,
              negativeMarking: {
                enabled: paper.negativeMarking?.enabled || false,
                perQuestionPenalty: paper.negativeMarking?.perQuestionPenalty || 0,
              },
              questions: paper.questions || [],
            });
          }
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to initialize paper editor');
      } finally {
        setLoading(false);
      }
    };

    fetchInitialData();
  }, [id, isEditing, importPdf]);

  useEffect(() => {
    if (pdfImport) headingRef.current?.focus();
  }, [pdfImport]);

  const handlePdfImport = async (event) => {
    event.preventDefault();
    if (!pdfFile || converting) return;
    setPdfError('');
    setConverting(true);

    try {
      const { readQuestionPaperPdf } = await import('../../utils/readQuestionPaperPdf');
      const { paper: { declaredMaxMarks, ...paper }, unreadablePages } = await readQuestionPaperPdf(pdfFile);
      setFormData((prev) => ({ ...prev, ...paper }));
      setPdfImport({ questionCount: paper.questions.length, declaredMaxMarks, unreadablePages });
      setPdfFile(null);
    } catch (err) {
      setPdfError(err.message || 'Could not convert this PDF.');
    } finally {
      setConverting(false);
    }
  };

  useEffect(() => {
    if (focusNewQuestion.current) {
      focusNewQuestion.current = false;
      document.getElementById(`question-prompt-${formData.questions.length - 1}`)?.focus();
    }
  }, [formData.questions.length]);

  const openQuestionTypeDialog = (event) => {
    questionTypeTrigger.current = event.currentTarget;
    questionTypeDialog.current.showModal();
  };

  const handleAddQuestion = (questionType) => {
    questionTypeTrigger.current = null;
    questionTypeDialog.current.close();
    focusNewQuestion.current = true;
    setFormData((previous) => ({
      ...previous,
      questions: [
        ...previous.questions,
        {
          questionType,
          questionText: '',
          options: questionType === 'multiple-choice' ? ['', '', '', ''] : [],
          correctAnswer: null,
          acceptedAnswers: [],
          marks: 1,
          negativeMarks: previous.negativeMarking.enabled ? previous.negativeMarking.perQuestionPenalty : 0,
          explanation: '',
        },
      ],
    }));
  };

  const handleQuestionTypeChange = (index, questionType) => {
    setFormData((previous) => ({
      ...previous,
      questions: previous.questions.map((question, questionIndex) => questionIndex === index ? {
        ...question,
        questionType,
        options: question.options.length >= 2 ? question.options : ['', '', '', ''],
      } : question),
    }));
  };

  const handleRemoveQuestion = (index) => {
    if (formData.questions.length <= 1) {
      setError('Paper must have at least one question');
      return;
    }
    const updated = formData.questions.filter((_, idx) => idx !== index);
    setFormData({ ...formData, questions: updated });
  };

  const handleQuestionChange = (qIndex, field, value) => {
    const updated = [...formData.questions];
    updated[qIndex][field] = value;
    setFormData({ ...formData, questions: updated });
  };

  const handleOptionChange = (qIndex, optIndex, value) => {
    const updated = [...formData.questions];
    updated[qIndex].options[optIndex] = value;
    setFormData({ ...formData, questions: updated });
  };

  const calculatedTotalMarks = formData.questions.reduce((sum, question) => sum + (Number(question.marks) || 0), 0);
  const declaredMaxMarks = pdfImport?.declaredMaxMarks;
  const marksMismatch = declaredMaxMarks != null && Math.abs(declaredMaxMarks - calculatedTotalMarks) > 1e-8;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    // Validation
    if (!formData.title.trim()) {
      setError('Paper title is required');
      return;
    }

    if (!formData.subject) {
      setError('Please assign a subject to this paper');
      return;
    }

    if (isEmptyNumber(formData.duration) || toNumber(formData.duration) < 1) {
      setError('Duration must be at least 1 minute');
      return;
    }

    if (isEmptyNumber(formData.passingMarks)) {
      setError('Passing marks are required');
      return;
    }

    if (!formData.questions.length) {
      setError('Add at least one question before saving the paper');
      return;
    }

    for (let i = 0; i < formData.questions.length; i++) {
      const q = formData.questions[i];
      if (isEmptyNumber(q.marks) || toNumber(q.marks) < 0.5) {
        setError(`Question #${i + 1} marks must be at least 0.5`);
        return;
      }
      if (!q.questionText.trim()) {
        setError(`Question #${i + 1} text cannot be empty`);
        return;
      }
      if (q.questionType === 'fill-in-the-blank') {
        const acceptedAnswers = (q.acceptedAnswers || []).map((answer) => answer.trim()).filter(Boolean);
        if (!acceptedAnswers.length || acceptedAnswers.some((answer) => answer.length > 500)) {
          setError(`Enter at least one accepted answer of 500 characters or fewer per line for question #${i + 1}`);
          document.getElementById(`accepted-answers-${i}`)?.focus();
          return;
        }
        continue;
      }
      for (let j = 0; j < q.options.length; j++) {
        if (!String(q.options[j]).trim()) {
          setError(`Question #${i + 1}, Option ${j + 1} is empty`);
          return;
        }
      }
      if (!Number.isInteger(q.correctAnswer) || q.correctAnswer < 0 || q.correctAnswer >= q.options.length) {
        setError(`Select the correct answer for question #${i + 1}`);
        document.getElementById(`correct-${i}-0`)?.focus();
        return;
      }
    }

    if (marksMismatch) {
      setError(`The questions must add up to the PDF's stated maximum of ${declaredMaxMarks} marks.`);
      return;
    }

    // Convert number fields (kept as text while typing) back to numbers
    const payload = {
      ...formData,
      duration: toNumber(formData.duration, 30),
      passingMarks: toNumber(formData.passingMarks, 0),
      negativeMarking: {
        ...formData.negativeMarking,
        perQuestionPenalty: toNumber(formData.negativeMarking.perQuestionPenalty, 0),
      },
      questions: formData.questions.map((q) => ({
        ...q,
        marks: toNumber(q.marks, 1),
        negativeMarks: toNumber(q.negativeMarks, 0),
      })),
    };

    try {
      setSubmitting(true);
      if (isEditing) {
        await axiosClient.put(`/question-papers/${id}`, payload);
      } else {
        await axiosClient.post('/question-papers', payload);
      }
      navigate('/admin/question-papers');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save question paper');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingSpinner text="Loading paper content..." />;

  if (importPdf && !pdfImport) {
    return (
      <div className="container py-4">
        <Link to="/admin/question-papers" className="text-decoration-none text-muted small d-inline-flex align-items-center gap-1 mb-2">
          <ArrowLeft size={16} aria-hidden="true" /> Back to Question Papers
        </Link>
        <h2 className="fw-bold mb-3">Upload Question Paper PDF</h2>
        <form className="card custom-card p-4" onSubmit={handlePdfImport}>
          <AlertMessage message={pdfError} />
          <label htmlFor="question-paper-pdf" className="form-label fw-semibold">Question paper PDF *</label>
          <input
            id="question-paper-pdf"
            type="file"
            className="form-control"
            accept="application/pdf,.pdf"
            aria-describedby="question-paper-pdf-help"
            required
            disabled={converting}
            onChange={(event) => {
              setPdfFile(event.target.files[0] || null);
              setPdfError('');
            }}
          />
          <div id="question-paper-pdf-help" className="form-text">
            Use a single-column PDF with selectable text and numbered questions. Use lettered options such as A. and B.
            for multiple choice and underscores with an “Answer: …” line for fill-in-the-blank questions.
            For alternate spellings, use “Answer: F1 (also accept: F1 score, f1score)”.
            Include “Duration: 45 minutes”, “Maximum Marks: 30”, marks beside each question such as “(2 marks)”,
            and correct answers such as “Correct Option: B” or an “Answer Key” with entries such as “1. B”.
            Up to 10 MB and 100 pages.
          </div>
          <div className="mt-3">
            <button type="submit" className="btn btn-primary-custom d-inline-flex align-items-center gap-2" disabled={converting}>
              <Upload size={18} aria-hidden="true" /> Convert PDF
            </button>
            <span role="status" className="small text-muted ms-3">{converting ? 'Converting PDF…' : ''}</span>
          </div>
        </form>
      </div>
    );
  }

  const missingAnswers = pdfImport ? formData.questions.filter((question) => question.questionType === 'fill-in-the-blank'
    ? !question.acceptedAnswers?.some((answer) => answer.trim())
    : question.correctAnswer === null).length : 0;
  const missingMarks = pdfImport ? formData.questions.filter((question) => isEmptyNumber(question.marks)).length : 0;

  return (
    <div className="container py-4">
      {/* Header */}
      <div className="mb-4">
        <Link to="/admin/question-papers" className="text-decoration-none text-muted small d-inline-flex align-items-center gap-1 mb-2">
          <ArrowLeft size={16} /> Back to Question Papers
        </Link>
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div>
            <h2 ref={headingRef} tabIndex={pdfImport ? -1 : undefined} className="fw-bold mb-1">
              {pdfImport ? 'Review Imported Question Paper' : isEditing ? 'Edit Question Paper' : 'Create Question Paper'}
            </h2>
            <p className="text-muted small mb-0">Configure test settings and add multiple-choice or fill-in-the-blank questions</p>
          </div>
          <button type="submit" form="question-paper-form" className="btn btn-primary-custom d-flex align-items-center gap-2" disabled={submitting}>
            <Save size={18} /> {submitting ? 'Saving...' : 'Save Paper'}
          </button>
        </div>
      </div>

      <AlertMessage message={error} onClose={() => setError('')} />
      {pdfImport && (
        <p className="alert alert-info small">
          Imported {pdfImport.questionCount} {pdfImport.questionCount === 1 ? 'question' : 'questions'}.{' '}
          Review the questions, answers, and scoring settings, then save the paper as a draft.
          {missingAnswers > 0 && ` Questions missing a correct answer: ${missingAnswers}.`}
          {missingMarks > 0 && ` Questions missing marks: ${missingMarks}.`}
          {pdfImport.unreadablePages.length > 0 && ` Pages without selectable text were skipped (${pdfImport.unreadablePages.join(', ')}).`}
        </p>
      )}

      <form id="question-paper-form" onSubmit={handleSubmit}>
        {/* Paper Settings Card */}
        <div className="card custom-card p-4 mb-4">
          <h5 className="fw-bold mb-3 d-flex align-items-center gap-2">
            <FileText size={20} className="text-primary" /> Examination Parameters
          </h5>

          <div className="row g-3">
            <div className="col-md-8">
              <label htmlFor="question-paper-title" className="form-label small fw-semibold">Paper Title *</label>
              <input
                id="question-paper-title"
                type="text"
                className="form-control"
                placeholder="e.g. Full Stack Engineering Core Assessment"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                required
              />
            </div>

            <div className="col-md-4">
              <label htmlFor="question-paper-subject" className="form-label small fw-semibold">Subject *</label>
              <select
                id="question-paper-subject"
                className="form-select"
                value={formData.subject}
                onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                required
              >
                <option value="">Select Subject</option>
                {subjects.map((sub) => (
                  <option key={sub._id} value={sub._id}>
                    {sub.name} ({sub.code})
                  </option>
                ))}
              </select>
              {subjects.length === 0 && (
                <div className="form-text text-danger mt-1 small">
                  No subjects found. Please <Link to="/admin/subjects" className="fw-semibold">create a subject</Link> first.
                </div>
              )}
            </div>

            <div className="col-md-3">
              <label htmlFor="question-paper-duration" className="form-label small fw-semibold">Duration (Minutes) *</label>
              <input
                id="question-paper-duration"
                type="number"
                min="1"
                className="form-control"
                value={formData.duration}
                onChange={(e) => setFormData({ ...formData, duration: cleanNumberInput(e.target.value) })}
                required
              />
            </div>

            <div className="col-md-3">
              <label className="form-label small fw-semibold">Difficulty Level</label>
              <select
                className="form-select"
                value={formData.difficulty}
                onChange={(e) => setFormData({ ...formData, difficulty: e.target.value })}
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>

            <div className="col-md-3">
              <label className="form-label small fw-semibold">Total Calculated Marks</label>
              <div className="form-control bg-light fw-bold text-primary">
                {calculatedTotalMarks} Marks ({formData.questions.length} Questions)
              </div>
              {pdfImport && (
                <div className={`form-text${marksMismatch ? ' text-danger' : ''}`}>
                  {declaredMaxMarks == null ? 'Maximum marks could not be read from the PDF.' : `PDF maximum: ${declaredMaxMarks} marks.`}
                  {marksMismatch && ' Adjust the question marks to match the PDF maximum before saving.'}
                </div>
              )}
            </div>

            <div className="col-md-3">
              <label htmlFor="question-paper-passing-marks" className="form-label small fw-semibold">Passing Marks *</label>
              <input
                id="question-paper-passing-marks"
                type="number"
                min="0"
                step="any"
                className="form-control"
                value={formData.passingMarks}
                onChange={(e) => setFormData({ ...formData, passingMarks: cleanNumberInput(e.target.value) })}
                required
              />
            </div>

            {/* Negative Marking Configuration */}
            <div className="col-md-6">
              <div className="p-3 bg-light rounded-3 d-flex align-items-center justify-content-between">
                <div>
                  <div className="fw-semibold small">Negative Marking</div>
                  <div className="text-muted" style={{ fontSize: '0.75rem' }}>Deduct marks for incorrect candidate selections</div>
                </div>
                <div className="form-check form-switch fs-5">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={formData.negativeMarking.enabled}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        negativeMarking: { ...formData.negativeMarking, enabled: e.target.checked },
                      })
                    }
                  />
                </div>
              </div>
            </div>

            {formData.negativeMarking.enabled && (
              <div className="col-md-6">
                <label className="form-label small fw-semibold">Negative Penalty per Wrong Answer</label>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  className="form-control"
                  value={formData.negativeMarking.perQuestionPenalty}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      negativeMarking: {
                        ...formData.negativeMarking,
                        perQuestionPenalty: cleanNumberInput(e.target.value),
                      },
                    })
                  }
                />
              </div>
            )}

            <div className="col-12">
              <label className="form-label small fw-semibold">Instructions for Candidate</label>
              <textarea
                className="form-control"
                rows={2}
                value={formData.instructions}
                onChange={(e) => setFormData({ ...formData, instructions: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Dynamic Questions Builder */}
        <div className="mb-4">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="fw-bold mb-0">Examination Questions ({formData.questions.length}) *</h5>
            <button
              type="button"
              className="btn btn-outline-primary d-flex align-items-center gap-1 btn-sm"
              onClick={openQuestionTypeDialog}
            >
              <Plus size={16} /> Add Question
            </button>
          </div>

          <div className="d-flex flex-column gap-3">
            {formData.questions.map((q, qIndex) => (
              <div key={qIndex} className="card custom-card p-4">
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <span className="badge bg-primary text-white px-3 py-1 rounded-pill">
                    Question #{qIndex + 1}
                  </span>
                  <div className="d-flex align-items-center gap-3">
                    <div className="d-flex align-items-center gap-2">
                      <label htmlFor={`question-marks-${qIndex}`} className="small fw-semibold text-muted mb-0">Marks *</label>
                      <input
                        id={`question-marks-${qIndex}`}
                        type="number"
                        min="0.5"
                        step="any"
                        style={{ width: 70 }}
                        className="form-control form-control-sm"
                        value={q.marks}
                        onChange={(e) => handleQuestionChange(qIndex, 'marks', cleanNumberInput(e.target.value))}
                        required
                      />
                    </div>
                    {formData.questions.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger p-1"
                        title="Delete Question"
                        onClick={() => handleRemoveQuestion(qIndex)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mb-3">
                  <label htmlFor={`question-type-${qIndex}`} className="form-label small fw-semibold">Question Type *</label>
                  <select
                    id={`question-type-${qIndex}`}
                    className="form-select"
                    value={q.questionType || 'multiple-choice'}
                    onChange={(event) => handleQuestionTypeChange(qIndex, event.target.value)}
                    required
                  >
                    <option value="multiple-choice">Multiple Choice</option>
                    <option value="fill-in-the-blank">Fill in the Blank</option>
                  </select>
                </div>

                <div className="mb-3">
                  <label htmlFor={`question-prompt-${qIndex}`} className="form-label small fw-semibold">Question Prompt *</label>
                  <textarea
                    id={`question-prompt-${qIndex}`}
                    className="form-control"
                    rows={2}
                    placeholder={q.questionType === 'fill-in-the-blank' ? 'Example: The capital of France is ____.' : 'Enter the question statement clearly...'}
                    value={q.questionText}
                    onChange={(e) => handleQuestionChange(qIndex, 'questionText', e.target.value)}
                    required
                  />
                </div>

                {q.questionType === 'fill-in-the-blank' ? (
                  <div className="mb-3">
                    <label htmlFor={`accepted-answers-${qIndex}`} className="form-label small fw-semibold">Accepted Answers *</label>
                    <textarea
                      id={`accepted-answers-${qIndex}`}
                      aria-describedby={`accepted-answers-help-${qIndex}`}
                      className="form-control"
                      rows={2}
                      value={(q.acceptedAnswers || []).join('\n')}
                      onChange={(event) => handleQuestionChange(qIndex, 'acceptedAnswers', event.target.value.split('\n'))}
                      required
                    />
                    <div id={`accepted-answers-help-${qIndex}`} className="form-text">
                      Enter one accepted answer per line. Grading ignores capitalization and extra spaces.
                    </div>
                  </div>
                ) : (
                  <fieldset className="mb-3">
                    <legend className="form-label small fw-semibold float-none w-auto">Answer Options and Correct Answer *</legend>
                    <div id={`answer-options-help-${qIndex}`} className="form-text mt-0 mb-2">
                      Enter each option and select the correct answer.
                    </div>

                    <div className="row g-2">
                      {q.options.map((opt, optIndex) => (
                        <div key={optIndex} className="col-md-6">
                          <div className={`input-group ${q.correctAnswer === optIndex ? 'border-primary' : ''}`}>
                            <div className="input-group-text bg-light">
                              <input
                                id={`correct-${qIndex}-${optIndex}`}
                                className="form-check-input mt-0"
                                type="radio"
                                aria-label={`Mark option ${String.fromCharCode(65 + optIndex)} as correct for question ${qIndex + 1}`}
                                aria-describedby={`answer-options-help-${qIndex}`}
                                name={`correct_${qIndex}`}
                                checked={q.correctAnswer === optIndex}
                                onChange={() => handleQuestionChange(qIndex, 'correctAnswer', optIndex)}
                                title="Mark as correct answer"
                                required
                              />
                              <label htmlFor={`question-option-${qIndex}-${optIndex}`} className="ms-2 small fw-bold text-muted mb-0">
                                <span className="visually-hidden">Option </span>{String.fromCharCode(65 + optIndex)} *
                              </label>
                            </div>
                            <input
                              id={`question-option-${qIndex}-${optIndex}`}
                              type="text"
                              className="form-control"
                              placeholder={`Option ${String.fromCharCode(65 + optIndex)} text`}
                              value={opt}
                              onChange={(e) => handleOptionChange(qIndex, optIndex, e.target.value)}
                              required
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                )}

                {/* Optional Explanation */}
                <div>
                  <label className="form-label small fw-semibold">Explanation / Solution Note (Optional)</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="Rationale for the correct option (visible only to administrators during review)..."
                    value={q.explanation || ''}
                    onChange={(e) => handleQuestionChange(qIndex, 'explanation', e.target.value)}
                  />
                </div>
              </div>
            ))}
          </div>

          {formData.questions.length > 0 && (
            <div className="text-center mt-3">
              <button
                type="button"
                className="btn btn-outline-primary d-inline-flex align-items-center gap-1"
                onClick={openQuestionTypeDialog}
              >
                <Plus size={16} /> Add Another Question
              </button>
            </div>
          )}
        </div>

        {/* Bottom Save Bar */}
        <div className="d-flex justify-content-end gap-2 pt-3 border-top">
          <Link to="/admin/question-papers" className="btn btn-outline-custom">
            Cancel
          </Link>
          <button type="submit" className="btn btn-primary-custom" disabled={submitting}>
            {submitting ? 'Saving...' : 'Save Question Paper'}
          </button>
        </div>
      </form>
      <dialog
        ref={questionTypeDialog}
        className="custom-card border rounded-3 p-4"
        aria-labelledby="question-type-dialog-title"
        onClose={() => questionTypeTrigger.current?.focus()}
      >
        <h3 id="question-type-dialog-title" className="h5 fw-bold mb-3">Choose a question type</h3>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline-custom" onClick={() => handleAddQuestion('multiple-choice')}>Multiple Choice</button>
          <button type="button" className="btn btn-outline-custom" onClick={() => handleAddQuestion('fill-in-the-blank')}>Fill in the Blank</button>
        </div>
        <div className="mt-3 text-end">
          <button type="button" className="btn btn-light" onClick={() => questionTypeDialog.current.close()}>Cancel</button>
        </div>
      </dialog>
    </div>
  );
};

export default QuestionPaperEditor;
