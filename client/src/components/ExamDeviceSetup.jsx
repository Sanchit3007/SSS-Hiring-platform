import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import ExamCameraCheck from './ExamCameraCheck';
import { hasExtendedDisplay, isExamFullscreen } from '../utils/examFullscreen';

const ExamDevices = createContext(null);
export const useExamDevices = () => useContext(ExamDevices);
export const mediaSetupMessage = 'Camera and microphone access are required. Check both devices and their browser permissions, then try again.';

const cameraConstraints = (deviceId) => ({
  width: { ideal: 640 },
  height: { ideal: 480 },
  ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
});

export function ExamDeviceProvider() {
  const [admittedAttemptId, admitAttempt] = useState(null);
  const [camera, setCamera] = useState('idle');
  const [stream, setStream] = useState(null);
  const [microphone, setMicrophone] = useState('idle');
  const [microphoneStream, setMicrophoneStream] = useState(null);
  const [microphoneContext, setMicrophoneContext] = useState(null);
  const [cameraOptions, setCameraOptions] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState('');
  const [cameraSwitchFailed, setCameraSwitchFailed] = useState(false);
  const streamRef = useRef(null);
  const microphoneRef = useRef(null);
  const microphoneContextRef = useRef(null);
  const microphoneRequest = useRef(null);
  const preferredCamera = useRef('');
  const cameraRequest = useRef(null);
  const ownsFullscreen = useRef(false);
  const fullscreenGeneration = useRef(0);

  const exitFullscreen = useCallback(() => {
    const wasOwned = ownsFullscreen.current;
    ownsFullscreen.current = false;
    if (wasOwned && document.fullscreenElement === document.documentElement) {
      return document.exitFullscreen().catch(() => {});
    }
  }, []);

  const releaseDevices = useCallback(() => {
    cameraRequest.current = null;
    microphoneRequest.current = null;
    fullscreenGeneration.current++;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    microphoneRef.current?.getTracks().forEach((track) => track.stop());
    microphoneRef.current = null;
    void microphoneContextRef.current?.close().catch(() => {});
    microphoneContextRef.current = null;
    void exitFullscreen();
  }, [exitFullscreen]);

  useEffect(() => releaseDevices, [releaseDevices]);

  const reset = useCallback(() => {
    releaseDevices();
    admitAttempt(null);
    setStream(null);
    setMicrophoneStream(null);
    setMicrophoneContext(null);
    setMicrophone('idle');
    setCamera('idle');
    setCameraOptions([]);
    setSelectedCamera('');
    setCameraSwitchFailed(false);
    preferredCamera.current = '';
  }, [releaseDevices]);

  const cameraIsReady = useCallback(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    return track?.readyState === 'live' && !track.muted;
  }, []);

  const microphoneIsReady = useCallback(() => {
    const track = microphoneRef.current?.getAudioTracks()[0];
    return track?.readyState === 'live' && !track.muted;
  }, []);

  const adoptCamera = useCallback((media, deviceId) => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = media;
    preferredCamera.current = media.getVideoTracks()[0]?.getSettings().deviceId || deviceId || '';
    setSelectedCamera(preferredCamera.current);
    setStream(media);
    setCamera('active');
  }, []);

  const requestAudio = useCallback(async (withCamera) => {
    if (microphoneRequest.current || (withCamera && cameraRequest.current)) return false;
    if (withCamera && cameraIsReady() && microphoneIsReady()) return true;
    const request = Symbol('media');
    microphoneRequest.current = request;
    setMicrophone('requesting');
    if (withCamera) {
      cameraRequest.current = request;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
      setCamera('requesting');
      setCameraSwitchFailed(false);
    }

    let audioContext;
    let media;
    try {
      audioContext = new AudioContext();
      void audioContext.resume().catch(() => {});
      media = await navigator.mediaDevices.getUserMedia({
        // Preserve nearby voices in the microphone input for speech detection.
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false },
        video: withCamera ? cameraConstraints() : false,
      });
      if (microphoneRequest.current !== request) return false;
      const [audio] = media.getAudioTracks();
      const [video] = media.getVideoTracks();
      if (audio?.readyState !== 'live' || (withCamera && video?.readyState !== 'live')) {
        throw new Error('Required exam device unavailable');
      }
      // Keep track ownership separate so switching cameras leaves the microphone running.
      const audioStream = withCamera ? new MediaStream([audio]) : media;
      const videoStream = withCamera ? new MediaStream([video]) : null;
      microphoneRef.current?.getTracks().forEach((track) => track.stop());
      void microphoneContextRef.current?.close().catch(() => {});
      microphoneRef.current = audioStream;
      microphoneContextRef.current = audioContext;
      setMicrophoneStream(audioStream);
      setMicrophoneContext(audioContext);
      setMicrophone('active');
      if (videoStream) adoptCamera(videoStream);
      return true;
    } catch {
      if (microphoneRequest.current === request) setMicrophone('unavailable');
      if (withCamera && cameraRequest.current === request) setCamera('unavailable');
      return false;
    } finally {
      if (microphoneRequest.current === request) microphoneRequest.current = null;
      if (cameraRequest.current === request) cameraRequest.current = null;
      if (audioContext && microphoneContextRef.current !== audioContext) {
        media?.getTracks().forEach((track) => track.stop());
        void audioContext.close().catch(() => {});
      }
    }
  }, [adoptCamera, cameraIsReady, microphoneIsReady]);

  useEffect(() => {
    const track = microphoneStream?.getAudioTracks()[0];
    if (!track) return;
    const interrupted = () => setMicrophone('interrupted');
    const resumed = () => setMicrophone('active');
    track.addEventListener('ended', interrupted);
    track.addEventListener('mute', interrupted);
    track.addEventListener('unmute', resumed);
    if (track.readyState === 'ended' || track.muted) interrupted();
    return () => {
      track.removeEventListener('ended', interrupted);
      track.removeEventListener('mute', interrupted);
      track.removeEventListener('unmute', resumed);
    };
  }, [microphoneStream]);

  const requestCamera = useCallback(async (deviceId) => {
    const existing = streamRef.current;
    const currentDeviceId = existing?.getVideoTracks()[0]?.getSettings().deviceId;
    const cameraReady = cameraIsReady();
    if (cameraReady && (!deviceId || currentDeviceId === deviceId)) return true;
    if (cameraRequest.current) return false;
    const request = Symbol('camera');
    cameraRequest.current = request;
    setCameraSwitchFailed(false);
    if (cameraReady) {
      setCamera('switching');
    } else {
      existing?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
      setCamera('requesting');
    }

    const openCamera = (id) => navigator.mediaDevices.getUserMedia({
      video: cameraConstraints(id),
      audio: false,
    });

    try {
      const preferred = deviceId || preferredCamera.current;
      const media = await openCamera(preferred).catch((error) => {
        if (!deviceId && preferred && ['NotFoundError', 'OverconstrainedError'].includes(error.name) && cameraRequest.current === request) {
          return openCamera();
        }
        throw error;
      });
      if (cameraRequest.current !== request) {
        media.getTracks().forEach((track) => track.stop());
        return false;
      }
      adoptCamera(media, deviceId);
      return true;
    } catch {
      if (cameraRequest.current === request) {
        setCamera(cameraIsReady() ? 'active' : 'unavailable');
        if (deviceId) setCameraSwitchFailed(true);
      }
      return false;
    } finally {
      if (cameraRequest.current === request) cameraRequest.current = null;
    }
  }, [adoptCamera, cameraIsReady]);

  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!stream || !devices?.enumerateDevices) return;
    let current = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const all = await devices.enumerateDevices();
        if (current) setCameraOptions(all.filter(({ kind, deviceId }) => kind === 'videoinput' && deviceId));
      } catch {
        if (current) setCameraOptions([]);
      }
    };
    void refresh();
    devices.addEventListener('devicechange', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      devices.removeEventListener('devicechange', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [stream]);

  useEffect(() => {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    let muteTimer;
    const interrupted = () => { if (!cameraRequest.current) setCamera('interrupted'); };
    const muted = () => {
      clearTimeout(muteTimer);
      muteTimer = setTimeout(interrupted, 2000);
    };
    const resumed = () => {
      clearTimeout(muteTimer);
      if (!cameraRequest.current) setCamera('active');
    };
    track.addEventListener('ended', interrupted);
    track.addEventListener('mute', muted);
    track.addEventListener('unmute', resumed);
    if (track.readyState === 'ended') interrupted();
    else if (track.muted) muted();

    return () => {
      clearTimeout(muteTimer);
      track.removeEventListener('ended', interrupted);
      track.removeEventListener('mute', muted);
      track.removeEventListener('unmute', resumed);
    };
  }, [stream]);

  const requestFullscreen = useCallback(async () => {
    const audioContext = microphoneContextRef.current;
    if (audioContext?.state === 'suspended') void audioContext.resume().catch(() => {});
    if (document.fullscreenElement === document.documentElement) return isExamFullscreen();
    const generation = fullscreenGeneration.current;
    try {
      await document.documentElement.requestFullscreen();
      if (generation !== fullscreenGeneration.current) {
        if (document.fullscreenElement === document.documentElement) await document.exitFullscreen();
        return false;
      }
      ownsFullscreen.current = true;
      return isExamFullscreen();
    } catch {
      return false;
    }
  }, []);

  return (
    <ExamDevices.Provider value={{ admittedAttemptId, admitAttempt, camera, stream, cameraOptions, selectedCamera, cameraSwitchFailed,
      cameraIsReady, requestCamera, microphone, microphoneStream, microphoneContext, microphoneIsReady,
      requestMicrophone: () => requestAudio(false), requestDevices: () => requestAudio(true), requestFullscreen, exitFullscreen, reset }}>
      <Outlet />
    </ExamDevices.Provider>
  );
}

export default function ExamDeviceSetup({ onReady, onDeviceDenied, resume = false, starting = false }) {
  const { camera, stream, cameraOptions, selectedCamera, cameraSwitchFailed, cameraIsReady, requestCamera,
    microphone, microphoneIsReady, requestDevices, requestFullscreen, exitFullscreen } = useExamDevices();
  const [requestingFullscreen, setRequestingFullscreen] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const cameraPanelRef = useRef(null);
  const cameraSelectId = useId();
  const switchingCamera = camera === 'switching';
  const requestingDevices = camera === 'requesting' || microphone === 'requesting';
  const devicesConnected = (camera === 'active' || switchingCamera) && microphone === 'active';
  const displayError = 'Use one display for the exam. Disconnect or disable your extra displays, then try again.';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (camera === 'active') cameraPanelRef.current?.scrollIntoView({ block: 'nearest' });
  }, [camera]);

  const allowDevices = async () => {
    setError('');
    if (hasExtendedDisplay()) {
      setError(displayError);
      return;
    }
    if (!await requestDevices() && mounted.current) onDeviceDenied();
  };

  const openExam = async () => {
    setError('');
    if (hasExtendedDisplay()) {
      setError(displayError);
      return;
    }
    if (!cameraIsReady() || !microphoneIsReady()) {
      onDeviceDenied();
      return;
    }
    setRequestingFullscreen(true);
    const entered = await requestFullscreen();
    if (!mounted.current) {
      if (entered) void exitFullscreen();
      return;
    }
    setRequestingFullscreen(false);
    if (hasExtendedDisplay()) {
      if (entered) void exitFullscreen();
      setError(displayError);
    } else if (!entered) {
      setError('Fullscreen could not open. Use a browser that supports fullscreen and try again.');
    } else if (!cameraIsReady() || !microphoneIsReady()) {
      void exitFullscreen();
      onDeviceDenied();
    } else {
      onReady();
    }
  };

  return (
    <div>
      {error && <p className="alert alert-warning small" role="alert">{error}</p>}
      {devicesConnected ? (
        <>
          <div ref={cameraPanelRef} className="exam-camera-setup mb-3">
            {cameraOptions.length > 1 && (
              <div className="mb-2">
                <label htmlFor={cameraSelectId} className="form-label small fw-semibold mb-1">Camera</label>
                <select id={cameraSelectId} className="form-select" value={selectedCamera}
                  onChange={(event) => { void requestCamera(event.target.value); }} disabled={switchingCamera || requestingFullscreen || starting}>
                  {!cameraOptions.some(({ deviceId }) => deviceId === selectedCamera) && <option value={selectedCamera}>Current camera</option>}
                  {cameraOptions.map(({ deviceId, label }, index) => <option key={deviceId} value={deviceId}>{label || `Camera ${index + 1}`}</option>)}
                </select>
              </div>
            )}
            <ExamCameraCheck stream={stream} />
            {switchingCamera && <p className="small text-muted mb-0 mt-2" role="status">Switching camera…</p>}
            {cameraSwitchFailed && <p className="small text-warning-emphasis mb-0 mt-2" role="status">Could not switch cameras. Your current camera is still available.</p>}
          </div>
          <p className="small text-success mb-3" role="status">Microphone connected</p>
          <button type="button" className="btn btn-primary-custom" onClick={openExam}
            disabled={switchingCamera || requestingFullscreen || starting}>
            {starting ? 'Opening examination…' : resume ? 'Enter fullscreen and resume' : 'Enter fullscreen and start'}
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-primary-custom" onClick={allowDevices}
            disabled={requestingDevices || switchingCamera || requestingFullscreen || starting}>
            {resume ? 'Resume Examination' : 'Start Examination'}
          </button>
          {requestingDevices && <p className="small mt-2 mb-0" role="status">Allow camera and microphone access in your browser to continue.</p>}
        </>
      )}
    </div>
  );
}
