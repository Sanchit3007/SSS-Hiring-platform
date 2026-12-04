const superscriptDigits = '⁰¹²³⁴⁵⁶⁷⁸⁹';

function normalizeTextAnswer(answer) {
  if (typeof answer !== 'string') return '';
  return answer.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
    .replace(/[⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (power) => `^${[...power].map((char) => {
      if (char === '⁺') return '+';
      if (char === '⁻') return '-';
      return superscriptDigits.indexOf(char);
    }).join('')}`)
    .replace(/\s*\^\s*(?=[+−-]?\d)/g, '^')
    .replace(/\^−(?=\d)/g, '^-');
}

function evaluateAnswer(question, answer, paperSnapshot) {
  let isCorrect;
  if (question.questionType === 'fill-in-the-blank') {
    const text = normalizeTextAnswer(answer?.textAnswer);
    if (!text) return { status: 'unanswered', marksAwarded: 0 };
    isCorrect = question.acceptedAnswers?.some((accepted) => normalizeTextAnswer(accepted) === text);
  } else {
    const choice = answer?.selectedOption;
    if (choice == null || choice === -1) return { status: 'unanswered', marksAwarded: 0 };
    isCorrect = Number(choice) === Number(question.correctAnswer);
  }

  if (isCorrect) return { status: 'correct', marksAwarded: Number(question.marks) || 1 };
  const penalty = Number(question.negativeMarks) > 0
    ? Number(question.negativeMarks)
    : paperSnapshot.negativeMarking?.enabled ? paperSnapshot.negativeMarking.perQuestionPenalty || 0 : 0;
  return { status: 'wrong', marksAwarded: -penalty || 0 };
}

function prepareAttemptAnswers(questions, answers) {
  const questionsById = new Map(questions.map((question) => [String(question._id), question]));
  const prepared = new Map();
  const answeredAt = new Date();

  for (const answer of answers) {
    const questionId = String(answer?.questionId);
    const question = questionsById.get(questionId);
    if (!question) continue;

    if (question.questionType === 'fill-in-the-blank') {
      const textAnswer = answer.textAnswer ?? '';
      if (typeof textAnswer !== 'string' || textAnswer.length > 500) return null;
      if (!textAnswer.trim()) {
        prepared.delete(questionId);
        continue;
      }
      prepared.set(questionId, { questionId, textAnswer, answeredAt });
    } else {
      const choice = Number(answer.selectedOption);
      if (answer.selectedOption == null || answer.selectedOption === '' || choice === -1) {
        prepared.delete(questionId);
        continue;
      }
      if (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length) return null;
      prepared.set(questionId, { questionId, selectedOption: choice, answeredAt });
    }
  }

  return [...prepared.values()];
}

module.exports = { evaluateAnswer, prepareAttemptAnswers };
