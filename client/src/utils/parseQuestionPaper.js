const questionStart = /^(?:(?:question|q\.?)\s*(?:no\.?\s*)?)?(\d{1,4})\s*(?:\.(?!\d)|[):\-])\s*(.*)$/i;
const optionStart = /(?:^|\s)(?:\(([A-H])\)|([A-H])[.)])\s+(?=\S)/g;
const answerStart = /^(?:(?:correct\s+)?(?:answer|option)|ans\.?)\s*(?::|\.|-|\bis\b)\s*(.+)$/i;
const optionAnswer = /^(?:option\s+)?\(?([A-H])\b/i;
const answerKeyStart = /^(?:answers?\s*key|correct\s+(?:answers|options)|answers)\b\s*[:\-]?\s*(.*)$/i;
const answerKeyEntry = /\b(?:Q\s*)?(\d{1,4})\s*(?:[.):=\-]\s*|\s+)\(?([A-H])\b/gi;
const numberedKey = /(?:^|[\s;,])(?:Q\s*)?(\d{1,4})\s*(?:\.(?!\d)|[:)=\-])\s*/gi;
const fillInHeading = /\bfill[\s-]+in[\s-]+the[\s-]+blanks?\b/i;
const marksAtEnd = /\s*(?:\(\s*(\d+(?:\.\d+)?)\s*(?:marks?|points?)\s*\)|\[\s*(\d+(?:\.\d+)?)\s*(?:marks?|points?)?\s*\])\s*$/i;
const marksLine = /^(?:(?:marks?|points?)\s*[:=\-]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s+(?:marks?|points?))\s*$/i;
const markedCorrect = /\s*[([]\s*correct\s*[)\]]\s*$/i;
const parenthesizedAlternatives = /\s*\(\s*also\s+accept(?:ed)?\s*:\s*(.*)\)\s*\.?$/i;
const trailingAlternatives = /(?:^|\s+|\s*[;,]\s*)also\s+accept(?:ed)?\s*:\s*(.+)$/i;

function splitAlternatives(text) {
  const alternatives = [];
  let depth = 0;
  let start = 0;
  for (const match of text.matchAll(/[()[\]{};,|]|\s+or\s+/gi)) {
    if ('([{'.includes(match[0])) depth++;
    else if (')]}'.includes(match[0])) depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      alternatives.push(text.slice(start, match.index));
      start = match.index + match[0].length;
    }
  }
  alternatives.push(text.slice(start));
  return alternatives;
}

function readAcceptedAnswers(textAnswers) {
  const answers = new Map();
  for (const answer of textAnswers) {
    const annotation = answer.match(parenthesizedAlternatives) || answer.match(trailingAlternatives);
    const primary = annotation ? answer.slice(0, annotation.index) : answer;
    const variants = primary.split('|');
    if (annotation) variants.push(...splitAlternatives(annotation[1]));

    for (const variant of variants) {
      const text = variant.trim();
      const normalized = text.normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
      if (normalized && !answers.has(normalized)) answers.set(normalized, text);
    }
  }
  return [...answers.values()];
}

function readDuration(text) {
  const match = text.match(/\b(?:duration\b(?:\s*\((?:minutes?|mins?)\))?|time\s+(?:allowed|limit)\b|time(?=\s*[:=]))\s*[:=\-]?\s*(\d+)(?:\s*:\s*(\d{2})\b|\s*(h(?:ours?|rs?)?)\b(?:\s*(\d+)\s*(?:m(?:in(?:ute)?s?)?)\b)?)?/i);
  if (!match) return '';
  const [, first, clockMinutes, hours, extraMinutes] = match;
  const duration = hours || clockMinutes ? Number(first) * 60 + Number(clockMinutes || extraMinutes || 0) : Number(first);
  return duration > 0 ? duration : '';
}

function readUniformMarks(line) {
  const match = line.match(/\beach\s+question\s+(?:carries|is\s+worth)\s+(\d+(?:\.\d+)?)\s*(?:marks?|points?)\b/i)
    || line.match(/\b(\d+(?:\.\d+)?)\s*(?:marks?|points?)\s+(?:per\s+question|each)\b/i)
    || line.match(/\b(?:marks?|points?)\s+per\s+question\s*[:=]\s*(\d+(?:\.\d+)?)/i);
  return match ? Number(match[1]) : undefined;
}

export function parseQuestionPaper(text, filename) {
  const blocks = [];
  const answers = new Map();
  let block;
  let currentOption;
  let readingKey = false;
  let readingExplanation = false;
  let paperMarksPerQuestion;
  let sectionMarksPerQuestion;
  let inSection = false;
  let fillInSection = false;

  const answerText = text
    .replace(/\r?\n[ \t]*(?=\(?[ \t]*also[ \t]+accept(?:ed)?[ \t]*:)/gi, ' ')
    .replace(/(\([ \t]*also[ \t]+accept(?:ed)?[ \t]*:)[ \t]*\r?\n[ \t]*/gi, '$1 ');
  for (const rawLine of answerText.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || /^page\s+\d+(?:\s+(?:of|\/)\s*\d+)?$/i.test(line)) continue;

    const keyHeading = line.match(answerKeyStart);
    if (keyHeading) readingKey = true;
    if (readingKey) {
      const keyLine = keyHeading ? keyHeading[1] : line;
      const numbered = [...keyLine.matchAll(numberedKey)];
      const entries = numbered.length ? numbered.map((match, index) => [
        match[1],
        keyLine.slice(match.index + match[0].length, numbered[index + 1]?.index).replace(/[;,]\s*$/, '').trim(),
      ]) : [...keyLine.matchAll(answerKeyEntry)].map(([, number, letter]) => [number, letter]);
      for (const [number, answer] of entries) {
        const key = Number(number);
        answers.set(key, !answers.has(key) || answers.get(key)?.toLowerCase() === answer.toLowerCase() ? answer : null);
      }
      continue;
    }

    const start = line.match(questionStart);
    const typeHeading = /^(?:fill[\s-]+in[\s-]+the[\s-]+blanks?|multiple[\s-]+choice(?:\s+questions)?)[.:]?$/i.test(line);
    const sectionHeading = typeHeading || /^(?:section|part)\s+(?:[A-Z]|\d+|[IVX]+)(?:$|\s|[.:-])/i.test(line);
    const uniformMarks = start ? undefined : readUniformMarks(line);
    if (sectionHeading) {
      inSection = true;
      fillInSection = fillInHeading.test(line);
      sectionMarksPerQuestion = uniformMarks;
      block = undefined;
    } else if (uniformMarks !== undefined) {
      if (inSection) sectionMarksPerQuestion = uniformMarks;
      else if (!blocks.length) paperMarksPerQuestion = uniformMarks;
    }
    if (sectionHeading || (uniformMarks !== undefined && !block)) continue;

    if (start) {
      block = {
        number: Number(start[1]),
        prompt: '',
        options: new Map(),
        answers: new Set(),
        explanation: '',
        defaultMarks: sectionMarksPerQuestion ?? paperMarksPerQuestion,
        fillInSection,
      };
      blocks.push(block);
      line = start[2];
      currentOption = undefined;
      readingExplanation = false;
    }
    if (!block || !line) continue;

    const answer = line.match(answerStart);
    if (answer) {
      block.answers.add(answer[1].trim());
      readingExplanation = false;
      currentOption = undefined;
      continue;
    }

    const explanation = line.match(/^explanation\s*:\s*(.*)$/i);
    if (explanation) {
      block.explanation = explanation[1];
      readingExplanation = true;
      continue;
    }

    if (readingExplanation) {
      block.explanation = `${block.explanation} ${line}`.trim();
      continue;
    }

    const standaloneMarks = !start && line.match(marksLine);
    if (standaloneMarks) {
      block.marks = Number(standaloneMarks[1] || standaloneMarks[2]);
      continue;
    }

    const endingMarks = line.match(marksAtEnd);
    if (endingMarks) {
      block.marks = Number(endingMarks[1] || endingMarks[2]);
      line = line.slice(0, endingMarks.index);
    }

    // Allow multiple lettered options on a line and wrapped option text.
    const labels = [...line.matchAll(optionStart)].filter((match, index, matches) => {
      const letter = match[1] || match[2];
      const previous = index ? matches[index - 1][1] || matches[index - 1][2] : currentOption;
      return previous ? letter > previous : letter === 'A';
    });
    const continuation = line.slice(0, labels[0]?.index ?? line.length).trim();
    if (continuation) {
      if (currentOption) {
        block.options.set(currentOption, `${block.options.get(currentOption)} ${continuation}`.trim());
      } else if (!block.answers.size) {
        block.prompt = `${block.prompt} ${continuation}`.trim();
      }
    }

    labels.forEach((match, index) => {
      currentOption = match[1] || match[2];
      block.options.set(currentOption, line.slice(match.index + match[0].length, labels[index + 1]?.index).trim());
    });
  }

  const seenNumbers = new Set();
  const repeatedNumbers = new Set();
  for (const { number } of blocks) {
    if (seenNumbers.has(number)) repeatedNumbers.add(number);
    seenNumbers.add(number);
  }

  const declaredMaxMarks = Number(text.match(/\b(?:max(?:imum)?\.?|total|full)\s+(?:marks?|points?|score)\s*[:=\-]?\s*(\d+(?:\.\d+)?)/i)?.[1]) || null;
  const passingMarks = text.match(/\b(?:pass(?:ing)?\s+(?:marks?|score)|(?:marks?|score)\s+to\s+pass)\s*[:=\-]?\s*(\d+(?:\.\d+)?)(?![\d.])(?!(?:\s*%))/i);

  const questions = blocks.map(({ number, prompt, options, answers: inlineAnswers, marks, defaultMarks, explanation, fillInSection }) => {
    const keyAnswer = repeatedNumbers.has(number) ? undefined : answers.get(number);
    const scoring = { marks: marks ?? defaultMarks ?? '', negativeMarks: 0, explanation };
    const isFillIn = !options.size && (fillInSection || /_{2,}/.test(prompt));
    if (isFillIn) {
      const textAnswers = [...inlineAnswers];
      if (keyAnswer) textAnswers.push(keyAnswer);
      return {
        ...scoring,
        questionType: 'fill-in-the-blank',
        questionText: prompt,
        options: [],
        acceptedAnswers: readAcceptedAnswers(textAnswers),
      };
    }

    const answerLetters = new Set([...inlineAnswers].map((answer) => answer.match(optionAnswer)?.[1]?.toUpperCase()));
    for (const [label, text] of options) {
      if (!markedCorrect.test(text)) continue;
      answerLetters.add(label);
      options.set(label, text.replace(markedCorrect, '').trim());
    }
    if (keyAnswer) answerLetters.add(keyAnswer.match(optionAnswer)?.[1]?.toUpperCase());
    const [resolvedAnswer] = keyAnswer !== null && answerLetters.size === 1 ? answerLetters : [];
    const lastLabel = [...options.keys()].at(-1) || 'B';
    const optionCount = Math.max(2, lastLabel.charCodeAt(0) - 64);
    const labels = Array.from({ length: optionCount }, (_, index) => String.fromCharCode(65 + index));

    return {
      ...scoring,
      questionType: 'multiple-choice',
      questionText: prompt,
      options: labels.map((label) => options.get(label) || ''),
      correctAnswer: options.get(resolvedAnswer) ? labels.indexOf(resolvedAnswer) : null,
    };
  });

  if (!questions.some(({ questionText, questionType, options }) => questionText && (
    questionType === 'fill-in-the-blank' || options.filter(Boolean).length >= 2
  ))) {
    throw new Error('No supported questions found. Use numbered questions with lettered choices or blanks marked with underscores.');
  }

  const totalMarks = questions.reduce((total, question) => total + Number(question.marks), 0);
  return {
    title: filename.replace(/\.pdf$/i, '').trim().slice(0, 200) || 'Imported Question Paper',
    duration: readDuration(text),
    declaredMaxMarks,
    passingMarks: passingMarks ? Number(passingMarks[1]) : Math.ceil((declaredMaxMarks ?? totalMarks) * 0.4),
    questions,
  };
}
