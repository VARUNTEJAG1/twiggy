import { useRef, useState } from 'react';

async function toWav(blob) {
  const ac = new AudioContext();
  const src = await ac.decodeAudioData(await blob.arrayBuffer());
  ac.close();
  const off = new OfflineAudioContext(1, Math.ceil(src.duration * 16000), 16000);
  const node = off.createBufferSource();
  node.buffer = src;
  node.connect(off.destination);
  node.start();
  const data = (await off.startRendering()).getChannelData(0);
  const v = new DataView(new ArrayBuffer(44 + data.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + data.length * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, data.length * 2, true);
  data.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}

export default function Mic({ token, onText, onError, disabled }) {
  const [state, setState] = useState('idle');
  const rec = useRef();

  async function toggle() {
    if (state === 'rec') return rec.current.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const parts = [];
      const r = new MediaRecorder(stream);
      rec.current = r;
      const limit = setTimeout(() => r.state === 'recording' && r.stop(), 28000);
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = async () => {
        clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        setState('wait');
        try {
          const res = await fetch('/api/stt', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + token, 'content-type': 'audio/wav' },
            body: await toWav(new Blob(parts)),
          });
          const j = await res.json();
          j.text ? onText(j.text) : onError(j.error || 'Could not catch that. Try again.');
        } catch {
          onError('Voice service unavailable. Type your order instead.');
        }
        setState('idle');
      };
      r.start();
      setState('rec');
    } catch {
      onError('Allow microphone access in your browser to use voice ordering.');
    }
  }

  return (
    <button
      type="button"
      title={disabled ? 'Voice requires GNANI_API_KEY' : 'Speak your order'}
      className={
        state === 'rec'
          ? 'inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-700'
          : 'btn-secondary !px-3.5'
      }
      disabled={state === 'wait'}
      onClick={toggle}
    >
      {state === 'rec' ? '■ Stop' : state === 'wait' ? '…' : '🎙 Voice'}
    </button>
  );
}
