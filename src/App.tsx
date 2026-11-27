import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';

type ModalView = 'ready' | 'recording' | 'results' | null;
const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export default function App() {
  const [bpm, setBpm] = useState(80);
  const [score, setScore] = useState<File | null>(null);
  const [scoreUrl, setScoreUrl] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalView>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [toast, setToast] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const metronomeRef = useRef<number | null>(null);
  const beatRef = useRef(0);

  useEffect(() => () => {
    if (scoreUrl) URL.revokeObjectURL(scoreUrl);
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (metronomeRef.current !== null) window.clearInterval(metronomeRef.current);
    void audioContextRef.current?.close();
  }, [scoreUrl, recordingUrl]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (modal !== 'recording') return;
    const interval = window.setInterval(() => setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000)), 500);
    return () => window.clearInterval(interval);
  }, [modal]);

  function chooseScore(file?: File) {
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    if (!isImage && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setToast('Please choose an image or PDF score.');
      return;
    }
    if (scoreUrl) URL.revokeObjectURL(scoreUrl);
    setScore(file);
    setScoreUrl(isImage ? URL.createObjectURL(file) : null);
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) { chooseScore(event.target.files?.[0]); }
  function onDrop(event: DragEvent<HTMLLabelElement>) { event.preventDefault(); chooseScore(event.dataTransfer.files[0]); }
  function setTempo(value: number) { setBpm(Math.max(40, Math.min(160, value))); }

  function openPractice() {
    setError('');
    setElapsed(0);
    setModal('ready');
  }

  async function startRecording() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('This browser does not support microphone recording. Try a recent version of Chrome, Edge, or Safari.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event: BlobEvent) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (metronomeRef.current !== null) window.clearInterval(metronomeRef.current);
        metronomeRef.current = null;
        void audioContextRef.current?.close();
        audioContextRef.current = null;
        const seconds = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (recordingUrl) URL.revokeObjectURL(recordingUrl);
        setRecordingUrl(URL.createObjectURL(blob));
        setRecordedSeconds(seconds);
        setModal('results');
      };
      recorder.start();
      startTimeRef.current = Date.now();
      setElapsed(0);
      setModal('recording');
      startMetronome(bpm);
    } catch (cause) {
      const errorName = cause instanceof DOMException ? cause.name : '';
      setError(errorName === 'NotAllowedError'
        ? 'Microphone access was blocked. Allow it in your browser settings to record.'
        : 'Could not start the microphone. Check that it is connected and try again.');
    }
  }

  function startMetronome(tempo: number) {
    try {
      const context = new AudioContext();
      audioContextRef.current = context;
      const tick = () => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = beatRef.current++ % 4 === 0 ? 1050 : 760;
        gain.gain.setValueAtTime(0.0001, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.11, context.currentTime + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.055);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.06);
      };
      beatRef.current = 0;
      tick();
      metronomeRef.current = window.setInterval(tick, 60_000 / tempo);
    } catch {
      // Audio recording can continue even if the browser can't play the click track.
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  function discardTake() {
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') {
      recorder.onstop = () => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      };
      recorder.stop();
    }
    if (metronomeRef.current !== null) window.clearInterval(metronomeRef.current);
    metronomeRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
    setModal(null);
  }

  function closeModal() {
    if (modal === 'recording') { discardTake(); return; }
    if (metronomeRef.current !== null) window.clearInterval(metronomeRef.current);
    metronomeRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
    setModal(null);
  }

  return <>
    <header className="topbar">
      <a className="brand" href="#practice" aria-label="Violin Buddy home"><span className="brand-mark">♬</span><span>violin buddy</span></a>
      <nav><a className="nav-active" href="#practice">Practice</a><a href="#how-it-works">How it works</a></nav>
      <button className="upgrade" onClick={() => setToast('Ad-free membership is coming soon.')}><span>✦</span> Go ad-free</button>
    </header>

    <main>
      <section className="hero" id="practice">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR PRACTICE, IN TUNE</div>
          <h1>A better practice<br />starts <em>right here.</em></h1>
          <p>Bring your sheet music. Play your part. Get a little feedback on your pitch and timing, one session at a time.</p>
          <div className="hero-note"><span>♫</span> Your patient practice partner, whenever you need one.</div>
        </div>
        <div className="hero-art" aria-hidden="true"><div className="art-sun" /><div className="art-note note-a">♪</div><div className="art-note note-b">♫</div><div className="art-ring ring-one" /><div className="art-ring ring-two" /><div className="art-violin">𝄞</div><div className="art-caption">find your<br /><i>flow</i></div><div className="art-spark">✳</div></div>
      </section>

      <section className="practice-card" aria-label="Practice setup">
        <div className="section-heading"><div><span className="step">01</span><h2>Set up your session</h2></div><span className="soft-label">TAKES ABOUT A MINUTE</span></div>
        <div className="setup-grid">
          <div className="upload-panel">
            <div className="panel-title"><span className="icon-tile lilac">♫</span><div><h3>Your sheet music</h3><p>Upload a clear photo or PDF of your score</p></div></div>
            <label className={`drop-zone ${score ? 'has-score' : ''}`} htmlFor="scoreInput" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
              <input ref={inputRef} type="file" id="scoreInput" accept="image/*,.pdf,application/pdf" onChange={onFileChange} />
              {!score && <><div className="upload-icon">↑</div><strong>Drop your score here</strong><span>or <u>browse files</u> · JPG, PNG, PDF</span></>}
              {score && <div className="score-preview" style={{ display: 'flex' }}>{scoreUrl ? <img src={scoreUrl} alt="Uploaded sheet music preview" /> : <span id="pdfBadge">♫ &nbsp;{score.name}</span>}</div>}
            </label>
            <div className="upload-foot"><span>◎</span> A straight-on, well-lit photo works best</div>
          </div>

          <div className="session-panel">
            <div className="panel-title"><span className="icon-tile peach">♩</span><div><h3>Choose your pace</h3><p>Set a tempo that feels comfortable</p></div></div>
            <div className="tempo-box">
              <div className="tempo-top"><span>PLAY AT</span><span className="tempo-hint">You can change this anytime</span></div>
              <div className="tempo-control"><button className="stepper" onClick={() => setTempo(bpm - 5)} aria-label="Decrease BPM">−</button><div className="tempo-value"><span>{bpm}</span><small>BPM</small></div><button className="stepper" onClick={() => setTempo(bpm + 5)} aria-label="Increase BPM">+</button></div>
              <input type="range" min="40" max="160" value={bpm} onChange={(event) => setTempo(Number(event.target.value))} aria-label="Tempo in beats per minute" />
              <div className="range-labels"><span>40 · Slow</span><span>160 · Brisk</span></div>
              <div className="tempo-chips">{[[60, 'Easy 60'], [80, 'Steady 80'], [100, 'Lively 100']].map(([value, label]) => <button key={value} className={bpm === value ? 'selected' : ''} onClick={() => setTempo(Number(value))}>{label}</button>)}</div>
            </div>
            <div className="session-tip"><span>✦</span><p><strong>New to this piece?</strong> Start slow, then build up when it feels good.</p></div>
          </div>
        </div>
        <div className="card-footer"><span className="privacy"><span>♧</span> Your recording stays on this device</span><button className="primary-btn" onClick={openPractice}>Start my practice <span>→</span></button></div>
      </section>

      <section className="how" id="how-it-works"><div className="how-heading"><span className="eyebrow">A SIMPLE LITTLE ROUTINE</span><h2>Three steps to a more mindful practice.</h2></div><div className="steps"><article><span className="step-icon lilac">01</span><h3>Bring your music</h3><p>Upload a photo or PDF of the passage you’re working on.</p></article><article><span className="step-icon peach">02</span><h3>Pick your tempo</h3><p>Choose a BPM that matches where you are today.</p></article><article><span className="step-icon mint">03</span><h3>Play and reflect</h3><p>Record a take and review your pitch and timing feedback.</p></article></div></section>
      <footer><a className="brand" href="#practice"><span className="brand-mark">♬</span><span>violin buddy</span></a><span>A kinder way to get a little better.</span><span>Made for the love of playing ♡</span></footer>
    </main>

    {modal && <div className="modal-backdrop open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
        <button className="modal-close" onClick={closeModal} aria-label="Close">×</button>
        {modal === 'ready' && <><span className="modal-label">YOUR PRACTICE · {bpm} BPM</span><h2 id="modalTitle">Ready when you are.</h2><p>{score ? <>Score selected: <strong>{score.name}</strong>.</> : 'You can practice without uploading a score.'} Find a quiet spot, tune up, and let’s take a breath.</p><div className="record-status"><span className="record-dot" /><span>Microphone is ready when you are.</span></div>{error && <p className="error-message" role="alert">{error}</p>}<div className="record-actions"><button className="primary-btn" onClick={() => void startRecording()}>Start recording <span>●</span></button><button className="secondary-btn" onClick={closeModal}>Maybe later</button></div><p className="privacy-modal">Your audio is recorded in this browser session. It is not uploaded.</p></>}
        {modal === 'recording' && <><span className="modal-label">YOUR PRACTICE · {bpm} BPM</span><h2 id="modalTitle">You’re doing great.</h2><p>Follow the steady click and play through your passage. Stop whenever you’re ready.</p><div className="record-status"><span className="record-dot live" /><span>Recording · {formatTime(elapsed)}</span></div><div className="bars">{Array.from({ length: 35 }, (_, i) => <i key={i} style={{ height: `${8 + ((i * 17) % 27)}px` }} />)}</div><div className="record-actions"><button className="primary-btn" onClick={stopRecording}>Finish this take <span>■</span></button><button className="secondary-btn" onClick={discardTake}>Discard take</button></div><p className="privacy-modal">Your audio stays on this device.</p></>}
        {modal === 'results' && <><span className="modal-label">TAKE SAVED · {bpm} BPM</span><h2 id="modalTitle">Nice work showing up.</h2><p>Your {formatTime(recordedSeconds)} take has been captured on this device. Take a moment to listen back.</p>{recordingUrl && <audio controls src={recordingUrl} className="playback" />}<div className="results-grid"><div className="result-metric"><small>SESSION TEMPO</small><strong>{bpm} <em>BPM</em></strong></div><div className="result-metric"><small>RECORDING</small><strong>{formatTime(recordedSeconds)}</strong></div></div><div className="result-note"><strong>Next step for score feedback</strong><br />Automatic intonation and timing grades need the notes in your score to be recognized. That score-reading step is not connected in this prototype, so we’ve kept this take honest instead of guessing at a grade.</div><div className="record-actions result-actions"><button className="primary-btn" onClick={openPractice}>Practice again <span>→</span></button><button className="secondary-btn" onClick={closeModal}>Done</button></div></>}
      </section>
    </div>}
    {toast && <div className="toast show" role="status">{toast}</div>}
  </>;
}
