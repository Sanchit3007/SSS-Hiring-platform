import { MicVAD } from '@ricky0123/vad-web';
import modelUrl from '../../node_modules/@ricky0123/vad-web/dist/silero_vad_v5.onnx?url';
import workletUrl from '../../node_modules/@ricky0123/vad-web/dist/vad.worklet.bundle.min.js?url';
import runtimeUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';
import wasmUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';

export async function createExamSpeechDetector(stream, audioContext, { onFrame, onSpeech }) {
  const assetRoot = new URL('.', new URL(workletUrl, window.location.href));
  if (new URL('silero_vad_v5.onnx', assetRoot).href !== new URL(modelUrl, window.location.href).href) {
    throw new Error('Speech detector assets must share a directory');
  }

  return MicVAD.new({
    model: 'v5',
    startOnLoad: false,
    baseAssetPath: assetRoot.href,
    audioContext,
    getStream: async () => stream,
    pauseStream: async () => {},
    resumeStream: async () => stream,
    ortConfig(ort) {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = {
        mjs: new URL(runtimeUrl, window.location.href).href,
        wasm: new URL(wasmUrl, window.location.href).href,
      };
    },
    positiveSpeechThreshold: 0.6,
    negativeSpeechThreshold: 0.4,
    minSpeechMs: 750,
    redemptionMs: 900,
    preSpeechPadMs: 0,
    onFrameProcessed: onFrame,
    onSpeechRealStart: onSpeech,
  });
}
