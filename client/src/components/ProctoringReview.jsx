import React, { useState } from 'react';
import { AlertTriangle, Mic, Video, ScanLine } from 'lucide-react';

const eventLabels = {
  'monitoring-started': 'Proctoring enabled',
  'fullscreen-exited': 'Exited fullscreen',
  'fullscreen-unavailable': 'Fullscreen unavailable',
  'tab-hidden': 'Left the exam tab',
  'window-blurred': 'Exam window lost focus',
  'camera-started': 'Camera connected',
  'camera-unavailable': 'Camera unavailable or permission denied',
  'camera-interrupted': 'Camera interrupted',
  'face-detection-unavailable': 'Face detection unavailable',
  'face-not-detected': 'No face detected for several samples',
  'multiple-faces': 'Multiple faces detected',
  'face-movement': 'Large change in face position',
  'second-person-detected': 'Possible second person in view',
  'person-detection-unavailable': 'Person detection unavailable',
  'speech-detected': 'Possible speech detected',
  'speech-monitoring-started': 'Speech detection active',
  'speech-detection-unavailable': 'Speech detection unavailable',
  'microphone-unavailable': 'Microphone unavailable or not enabled',
  'microphone-interrupted': 'Microphone interrupted',
};

const eventDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

function elapsedLabel(startTime, eventTime) {
  if (!startTime) return null;
  const seconds = Math.floor((new Date(eventTime) - new Date(startTime)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} into exam`;
}

function cameraInterruptionNotes(events, submittedAt) {
  const notes = new Map();
  let interruption;
  const closeInterruption = (endTime, description) => {
    const seconds = Math.round((new Date(endTime) - new Date(interruption.recordedAt)) / 1000);
    if (!Number.isFinite(seconds) || seconds < 0) return;
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    const duration = minutes ? `${minutes} min ${remainder} sec` : `${remainder} sec`;
    notes.set(interruption._id, `About ${duration} ${description}`);
  };

  for (const event of events) {
    if (event.type === 'camera-interrupted' || event.type === 'camera-unavailable') {
      interruption ||= event;
    } else if (event.type === 'camera-started' && interruption) {
      closeInterruption(event.recordedAt, 'until the camera reconnected');
      interruption = null;
    }
  }

  if (interruption) {
    if (submittedAt) closeInterruption(submittedAt, 'until submission');
    else notes.set(interruption._id, 'Reconnect pending');
  }
  return notes;
}

export default function ProctoringReview({ attempt }) {
  const [view, setView] = useState('all');
  const warnings = attempt.proctoringWarnings || [];
  const events = new Map((attempt.proctoringEvents || []).map((event) => [event._id, event]));
  const warningNumbers = new Map(warnings.map((warning, index) => [warning._id, index + 1]));
  warnings.forEach((warning) => events.set(warning._id, warning));
  const allEvents = view === 'all';
  const timeline = [...events.values()].sort((left, right) => new Date(left.recordedAt) - new Date(right.recordedAt));
  const entries = allEvents ? timeline : warnings;
  const interruptionNotes = allEvents ? cameraInterruptionNotes(timeline, attempt.submittedAt) : null;
  const closingWarning = attempt.submissionReason === 'proctoring-warning-limit' ? warnings.at(-1)?._id : null;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h6 className="fw-semibold mb-0">Proctoring timeline</h6>
        <div className="btn-group btn-group-sm" role="group" aria-label="Proctoring events to show">
          <button type="button" className={`btn btn-outline-secondary${allEvents ? '' : ' active'}`} aria-pressed={!allEvents}
            onClick={() => setView('warnings')}>
            Warnings ({warnings.length})
          </button>
          <button type="button" className={`btn btn-outline-secondary${allEvents ? ' active' : ''}`} aria-pressed={allEvents}
            onClick={() => setView('all')}>
            All events
          </button>
        </div>
      </div>
      {entries.length ? (
        <ol className="list-unstyled mb-0 proctoring-timeline">
          {entries.map((event) => {
            const warningNumber = warningNumbers.get(event._id);
            const triggeredSubmission = event._id === closingWarning;
            const isAudio = /^(microphone|speech)-/.test(event.type);
            const Icon = warningNumber ? AlertTriangle : isAudio ? Mic : event.type.startsWith('camera-') ? Video : ScanLine;
            const timestamp = new Date(event.recordedAt);
            const fullTime = Number.isFinite(timestamp.getTime()) ? eventDate.format(timestamp) : 'Time unavailable';
            const elapsed = elapsedLabel(attempt.startTime, event.recordedAt);

            return (
              <li key={event._id} className={`proctoring-timeline-event${triggeredSubmission ? ' proctoring-timeline-trigger' : ''}`}>
                <span className={`proctoring-timeline-icon ${warningNumber ? 'bg-warning-subtle text-warning-emphasis' : 'bg-body-secondary text-body-secondary'}`}>
                  <Icon size={16} aria-hidden="true" />
                </span>
                <div className="proctoring-timeline-description">
                  <span className="fw-semibold text-dark">{eventLabels[event.type] || event.type}</span>
                  {warningNumber && <span className="badge bg-warning-subtle text-warning-emphasis">Warning {warningNumber}</span>}
                  {triggeredSubmission && <span className="small text-warning-emphasis">Triggered auto-submission</span>}
                  {interruptionNotes?.has(event._id) && (
                    <span className="small text-muted">{interruptionNotes.get(event._id)}</span>
                  )}
                </div>
                <time className="proctoring-timeline-time small text-muted" dateTime={event.recordedAt} title={fullTime}>
                  {elapsed || fullTime}
                  {allEvents && elapsed && <span className="d-block">{fullTime}</span>}
                </time>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="border rounded-3 bg-light p-3 small text-muted mb-0" role="status">
          {allEvents ? 'No proctoring events were recorded.' : 'No warnings were recorded for this attempt.'}
        </p>
      )}
    </>
  );
}
