import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from '../api/axiosConfig';
import '../styles/exam.css';

const ExamPage = () => {
  const { examId } = useParams();
  const navigate = useNavigate();

  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(3600);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);

  // Proctoring state
  const [sessionId, setSessionId] = useState(null);
  const [violations, setViolations] = useState([]);
  const [suspicionScore, setSuspicionScore] = useState(0);
  const [proctoringWarning, setProctoringWarning] = useState('');
  const [cameraError, setCameraError] = useState('');

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const proctoringIntervalRef = useRef(null);

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch (err) {
      setCameraError('Camera access denied. Proctoring requires camera access.');
    }
  };

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (proctoringIntervalRef.current) clearInterval(proctoringIntervalRef.current);
  };

  const captureAndAnalyze = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current || !sessionId) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    canvas.width = 320; canvas.height = 240;
    ctx.drawImage(videoRef.current, 0, 0, 320, 240);
    const frameBase64 = canvas.toDataURL('image/jpeg', 0.7);

    try {
      const res = await axios.post('/proctor/analyze-frame/', { session_id: sessionId, frame: frameBase64 });
      const data = res.data;
      setSuspicionScore(data.suspicion_score || 0);
      if (data.violations && data.violations.length > 0) {
        setViolations(prev => [...data.violations, ...prev].slice(0, 10));
        const warningMap = {
          unknown_face: '⚠️ Face not recognized! Please ensure you are visible.',
          multiple_persons: '🚨 Multiple persons detected!',
          phone_detected: '📵 Phone detected! Please remove it.',
          gaze_off: '👁️ Please look at the screen.',
          face_absent: '⚠️ No face detected! Please sit in front of the camera.',
        };
        setProctoringWarning(warningMap[data.violations[0]] || '⚠️ Suspicious activity detected!');
        setTimeout(() => setProctoringWarning(''), 4000);
      }
    } catch (err) {
      console.error('Proctoring frame error:', err);
    }
  }, [sessionId]);

  const startProctoringSession = async () => {
    try {
      const res = await axios.post('/proctor/start-session/', { exam_id: examId });
      setSessionId(res.data.session_id);
    } catch (err) { console.error('Failed to start proctoring session:', err); }
  };

  const endProctoringSession = async () => {
    if (!sessionId) return;
    try { await axios.post('/proctor/end-session/', { session_id: sessionId }); }
    catch (err) { console.error('Failed to end session:', err); }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const res = await axios.get(`/exams/${examId}/questions/`);
        setQuestions(res.data);
        setLoading(false);
      } catch (err) { navigate('/student'); return; }
      await startWebcam();
      await startProctoringSession();
    };
    init();
    return () => stopWebcam();
  }, [examId]);

  useEffect(() => {
    if (!sessionId || submitted) return;
    proctoringIntervalRef.current = setInterval(captureAndAnalyze, 5000);
    return () => clearInterval(proctoringIntervalRef.current);
  }, [sessionId, submitted, captureAndAnalyze]);

  useEffect(() => {
    if (submitted || loading) return;
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) { clearInterval(timer); handleSubmit(); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [submitted, loading]);

  const formatTime = s => `${Math.floor(s/60)}:${(s%60<10?'0':'')}${s%60}`;
  const handleAnswer = (qId, oId) => setAnswers(prev => ({ ...prev, [qId]: oId }));
  const goNext = () => { if (currentIndex < questions.length - 1) setCurrentIndex(currentIndex + 1); };
  const goPrev = () => { if (currentIndex > 0) setCurrentIndex(currentIndex - 1); };

  const handleSubmit = async () => {
    if (submitted) return;
    setSubmitted(true);
    stopWebcam();
    await endProctoringSession();
    const payload = {
      exam_id: examId,
      answers: Object.entries(answers).map(([qid, optId]) => ({ question_id: parseInt(qid), option_id: optId })),
    };
    try {
      const res = await axios.post('/results/submit/', payload);
      const score = res.data.score;
      const total = questions.length;
      setResult({ score, total, percentage: ((score / total) * 100).toFixed(2) });
    } catch (err) {
      console.error('Submission failed', err);
      alert('Error submitting exam.');
      setSubmitted(false);
    }
  };

  if (loading) return <div className="exam-container">Loading questions...</div>;

  if (submitted && result) {
    return (
      <div className="exam-container result-container">
        <h1>Result</h1>
        <div className="score">{result.score} / {result.total}</div>
        <div className="correct-wrong">
          <p>Correct: {result.score}</p>
          <p>Wrong: {result.total - result.score}</p>
        </div>
        <div className="percentage">Percentage: {result.percentage}%</div>
        <button className="btn-primary" onClick={() => navigate('/student')}>Back to Dashboard</button>
      </div>
    );
  }

  const currentQuestion = questions[currentIndex];
  if (!currentQuestion) return <div>Error loading question</div>;
  const barColor = suspicionScore < 0.4 ? '#22c55e' : suspicionScore < 0.7 ? '#f97316' : '#ef4444';

  return (
    <div className="exam-container">
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {proctoringWarning && (
        <div style={{ background:'#ef4444', color:'white', padding:'0.75rem 1rem',
          borderRadius:'0.5rem', marginBottom:'1rem', fontWeight:'bold', textAlign:'center' }}>
          {proctoringWarning}
        </div>
      )}
      {cameraError && (
        <div style={{ background:'#f97316', color:'white', padding:'0.5rem 1rem',
          borderRadius:'0.5rem', marginBottom:'1rem', fontSize:'0.85rem' }}>
          {cameraError}
        </div>
      )}

      <div className="exam-header">
        <div className="timer">Time: {formatTime(timeLeft)}</div>
        <div className="question-counter">Question {currentIndex + 1} of {questions.length}</div>
      </div>

      <div style={{ display:'flex', gap:'1.5rem', marginBottom:'1rem' }}>
        <div style={{ flex: 1 }}>
          <div className="question-text">{currentIndex + 1}. {currentQuestion.text}</div>
          <div className="options">
            {currentQuestion.options.map(opt => (
              <label key={opt.id} className="option">
                <input type="radio" name={`q${currentQuestion.id}`} value={opt.id}
                  checked={answers[currentQuestion.id] === opt.id}
                  onChange={() => handleAnswer(currentQuestion.id, opt.id)} />
                {opt.text}
              </label>
            ))}
          </div>
        </div>

        {/* Webcam + suspicion panel */}
        <div style={{ width:'220px', flexShrink:0 }}>
          <video ref={videoRef} autoPlay muted
            style={{ width:'100%', borderRadius:'0.5rem', border:'2px solid #374151', background:'#111' }} />
          <div style={{ marginTop:'0.5rem' }}>
            <div style={{ fontSize:'0.75rem', color:'#9ca3af', marginBottom:'0.25rem' }}>Suspicion Score</div>
            <div style={{ background:'#1f2937', borderRadius:'0.25rem', height:'8px', overflow:'hidden' }}>
              <div style={{ width:`${suspicionScore*100}%`, background:barColor, height:'100%', transition:'width 0.5s ease' }} />
            </div>
            <div style={{ fontSize:'0.7rem', color:'#6b7280', marginTop:'0.2rem' }}>
              {(suspicionScore*100).toFixed(0)}% —{' '}
              {suspicionScore < 0.4 ? '✅ Normal' : suspicionScore < 0.7 ? '⚠️ Suspicious' : '🚨 High Risk'}
            </div>
          </div>
          {violations.length > 0 && (
            <div style={{ marginTop:'0.5rem', fontSize:'0.7rem', color:'#ef4444' }}>
              Last: {violations[0]}
            </div>
          )}
        </div>
      </div>

      <div className="navigation">
        <button onClick={goPrev} disabled={currentIndex === 0} className="btn-secondary">Previous</button>
        <button onClick={goNext} disabled={currentIndex === questions.length - 1} className="btn-secondary">Next</button>
        <button onClick={handleSubmit} className="btn-primary">Submit Exam</button>
      </div>
    </div>
  );
};

export default ExamPage;
