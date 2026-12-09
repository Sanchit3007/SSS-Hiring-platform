const eventTypes = [
  'monitoring-started',
  'fullscreen-exited',
  'fullscreen-unavailable',
  'tab-hidden',
  'window-blurred',
  'camera-started',
  'camera-unavailable',
  'camera-interrupted',
  'face-detection-unavailable',
  'face-not-detected',
  'multiple-faces',
  'face-movement',
  'second-person-detected',
  'person-detection-unavailable',
  'speech-detected',
  'speech-monitoring-started',
  'speech-detection-unavailable',
  'microphone-unavailable',
  'microphone-interrupted',
];

const warningEventTypes = ['fullscreen-exited', 'tab-hidden', 'window-blurred'];
const warningLimit = 3;
const warningMergeMs = 3000;

function proctoringSummary(attempt) {
  const warnings = attempt.proctoringWarnings || [];
  return {
    warningCount: warnings.length,
    warningLimit,
    lastWarningType: warnings.at(-1)?.type || null,
  };
}

module.exports = { eventTypes, warningEventTypes, warningLimit, warningMergeMs, proctoringSummary };
