const mongoose = require('mongoose');
const { eventTypes } = require('../services/proctoring');

const proctoringEventSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  type: { type: String, enum: eventTypes, required: true },
  recordedAt: { type: Date, required: true },
});

const examAttemptSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    drive: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RecruitmentDrive',
      required: true,
      index: true,
    },
    questionPaper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuestionPaper',
      default: null,
    },
    questionPapers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'QuestionPaper',
      },
    ],
    paperSnapshot: {
      title: String,
      duration: Number,
      totalMarks: Number,
      passingMarks: Number,
      negativeMarking: {
        enabled: Boolean,
        perQuestionPenalty: Number,
      },
      papers: [
        {
          _id: mongoose.Schema.Types.ObjectId,
          title: String,
          subjectName: String,
          subjectCode: String,
          questionCount: Number,
          totalMarks: Number,
        },
      ],
      questions: [
        {
          _id: mongoose.Schema.Types.ObjectId,
          questionText: String,
          questionType: { type: String, default: 'multiple-choice' },
          options: [String],
          correctAnswer: Number, // saved in snapshot for secure backend evaluation
          acceptedAnswers: [String],
          marks: Number,
          negativeMarks: Number,
          order: Number,
          paperId: mongoose.Schema.Types.ObjectId,
          paperTitle: String,
          subjectName: String,
          subjectCode: String,
          explanation: String,
        },
      ],
    },
    attemptNumber: {
      type: Number,
      required: true,
      default: 1,
    },
    startTime: {
      type: Date,
      required: true,
      default: Date.now,
    },
    deadline: {
      type: Date,
      required: true,
    },
    proctoringEvents: { type: [proctoringEventSchema], default: undefined, select: false },
    proctoringWarnings: { type: [proctoringEventSchema], default: undefined, select: false },
    answers: [
      {
        questionId: {
          type: mongoose.Schema.Types.ObjectId,
          required: true,
        },
        selectedOption: {
          type: Number, // index 0, 1, 2, 3, or -1 for cleared
          default: null,
        },
        textAnswer: {
          type: String,
          maxlength: 500,
        },
        answeredAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    score: {
      type: Number,
      default: 0,
    },
    totalMarks: {
      type: Number,
      default: 0,
    },
    percentage: {
      type: Number,
      default: 0,
    },
    isPassed: {
      type: Boolean,
      default: false,
    },
    submissionStatus: {
      type: String,
      enum: ['in-progress', 'submitted', 'auto-submitted', 'expired'],
      default: 'in-progress',
      index: true,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    submissionReason: {
      type: String,
      enum: ['proctoring-warning-limit'],
    },
  },
  {
    timestamps: true,
  }
);

examAttemptSchema.index({ student: 1, drive: 1, attemptNumber: 1 });
examAttemptSchema.index({ drive: 1, submissionStatus: 1 });

module.exports = mongoose.model('ExamAttempt', examAttemptSchema);
