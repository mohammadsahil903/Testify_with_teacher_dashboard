import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from '../api/axiosConfig';
import '../styles/global.css';

const PHOTOS_NEEDED = 20;

const Register = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [role, setRole] = useState('student');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [captureStarted, setCaptureStarted] = useState(false);
  const [photoCount, setPhotoCount] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [captureMsg, setCaptureMsg] = useState('');

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);
  const capturedRef = useRef([]);
  const photoCountRef = useRef(0);

  const navigate = useNavigate();

  // ── Start webcam ──────────────────────────────────────────────────────────
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { width: 320, height: 240 } 
      });
      streamRef.current = stream;
      setCaptureStarted(true);
      setCaptureMsg('Camera ready! Click "Capture My Face" to take 20 photos.');

      // Set video source after state update
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
      }, 100);

    } catch (err) {
      setError('Camera access denied. Please allow camera access and try again.');
    }
  };

  // ── Stop webcam ───────────────────────────────────────────────────────────
  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  // ── Capture one frame ─────────────────────────────────────────────────────
  const captureFrame = () => {
    return new Promise(resolve => {
      if (!videoRef.current || !canvasRef.current) return resolve(null);
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      canvas.width = 320;
      canvas.height = 240;
      ctx.drawImage(videoRef.current, 0, 0, 320, 240);
      canvas.toBlob(blob => {
        if (blob) {
          resolve(new File([blob], `face_${Date.now()}.jpg`, { type: 'image/jpeg' }));
        } else {
          resolve(null);
        }
      }, 'image/jpeg', 0.85);
    });
  };

  // ── Auto capture 20 photos ────────────────────────────────────────────────
  const startAutoCapture = () => {
    if (capturing) return;

    capturedRef.current = [];
    photoCountRef.current = 0;
    setPhotoCount(0);
    setCapturing(true);
    setCaptureMsg('Capturing... look at the camera and move slightly side to side.');

    intervalRef.current = setInterval(async () => {
      if (photoCountRef.current >= PHOTOS_NEEDED) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
        setCapturing(false);
        setCaptureMsg(`✅ Done! ${PHOTOS_NEEDED} photos captured. Fill the form and click Register.`);
        return;
      }

      const file = await captureFrame();
      if (file) {
        capturedRef.current.push(file);
        photoCountRef.current += 1;
        setPhotoCount(photoCountRef.current);
        setCaptureMsg(`Capturing... ${photoCountRef.current}/${PHOTOS_NEEDED}`);
      }
    }, 300);
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (role === 'student' && capturedRef.current.length < PHOTOS_NEEDED) {
      setError(`Please capture ${PHOTOS_NEEDED} face photos first.`);
      return;
    }

    setLoading(true);
    const formData = new FormData();
    formData.append('email', email);
    formData.append('password', password);
    formData.append('role', role);
    formData.append('first_name', firstName);
    formData.append('last_name', lastName);

    if (role === 'student') {
      capturedRef.current.forEach(file => formData.append('face_images', file));
    }

    try {
      await axios.post('/auth/register/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      stopCamera();
      navigate('/login');
    } catch (err) {
      setError(err.response?.data?.error || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="register-container">
      <div className="register-left">
        <div className="logo-large">Testify</div>
        <div className="tagline">Join the smarter way to learn</div>
      </div>

      <div className="register-right">
        <div className="form-header">
          <h2>Create an account</h2>
          <p>Start your journey with Testify</p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="input-group">
            <label>FIRST NAME</label>
            <input type="text" placeholder="First name" value={firstName}
              onChange={e => setFirstName(e.target.value)} required />
          </div>

          <div className="input-group">
            <label>LAST NAME</label>
            <input type="text" placeholder="Last name" value={lastName}
              onChange={e => setLastName(e.target.value)} required />
          </div>

          <div className="input-group">
            <label>EMAIL ADDRESS</label>
            <input type="email" placeholder="your@email.com" value={email}
              onChange={e => setEmail(e.target.value)} required />
          </div>

          <div className="input-group">
            <label>PASSWORD</label>
            <input type="password" placeholder="Create a strong password" value={password}
              onChange={e => setPassword(e.target.value)} required />
          </div>

          <div className="input-group">
            <label>ROLE</label>
            <div className="role-select">
              <label>
                <input type="radio" value="teacher" checked={role === 'teacher'}
                  onChange={e => setRole(e.target.value)} /> Teacher
              </label>
              <label>
                <input type="radio" value="student" checked={role === 'student'}
                  onChange={e => setRole(e.target.value)} /> Student
              </label>
            </div>
          </div>

          {/* ── Face capture (students only) ── */}
          {role === 'student' && (
            <div className="input-group">
              <label>FACE REGISTRATION (Required for exam proctoring)</label>

              {!captureStarted ? (
                <button type="button" onClick={startCamera} style={{
                  padding: '0.6rem 1.2rem', background: '#3b82f6', color: 'white',
                  border: 'none', borderRadius: '0.5rem', cursor: 'pointer',
                  marginTop: '0.5rem', fontSize: '0.95rem'
                }}>
                  📷 Start Camera
                </button>
              ) : (
                <div style={{ marginTop: '0.5rem' }}>
                  {/* Video feed */}
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    style={{
                      width: '100%', maxWidth: '320px', borderRadius: '0.5rem',
                      border: '2px solid #374151', background: '#000', display: 'block'
                    }}
                  />

                  {/* Hidden canvas */}
                  <canvas ref={canvasRef} style={{ display: 'none' }} />

                  {/* Capture button */}
                  {!capturing && photoCount < PHOTOS_NEEDED && (
                    <button type="button" onClick={startAutoCapture} style={{
                      marginTop: '0.6rem', padding: '0.5rem 1rem',
                      background: '#10b981', color: 'white', border: 'none',
                      borderRadius: '0.5rem', cursor: 'pointer', fontSize: '0.9rem'
                    }}>
                      📸 Capture My Face ({PHOTOS_NEEDED} photos)
                    </button>
                  )}

                  {/* Status message */}
                  {captureMsg && (
                    <p style={{
                      marginTop: '0.5rem', fontSize: '0.85rem',
                      color: photoCount >= PHOTOS_NEEDED ? '#10b981' : '#f59e0b'
                    }}>
                      {captureMsg}
                    </p>
                  )}

                  {/* Progress bar */}
                  {photoCount > 0 && (
                    <div style={{ marginTop: '0.4rem' }}>
                      <div style={{
                        background: '#e5e7eb', borderRadius: '0.25rem', height: '8px'
                      }}>
                        <div style={{
                          width: `${(photoCount / PHOTOS_NEEDED) * 100}%`,
                          background: photoCount >= PHOTOS_NEEDED ? '#10b981' : '#3b82f6',
                          height: '100%', borderRadius: '0.25rem',
                          transition: 'width 0.2s ease'
                        }} />
                      </div>
                      <p style={{ fontSize: '0.75rem', color: '#6b7280', marginTop: '0.2rem' }}>
                        {photoCount} / {PHOTOS_NEEDED} photos
                      </p>
                    </div>
                  )}

                  {/* Recapture */}
                  {photoCount >= PHOTOS_NEEDED && (
                    <button type="button" onClick={startAutoCapture} style={{
                      marginTop: '0.4rem', padding: '0.3rem 0.8rem',
                      background: '#6b7280', color: 'white', border: 'none',
                      borderRadius: '0.4rem', cursor: 'pointer', fontSize: '0.8rem'
                    }}>
                      🔄 Recapture
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {error && <div className="error-message">{error}</div>}

          <button type="submit" className="register-btn" disabled={loading}>
            {loading ? 'Registering...' : 'Register'}
          </button>
        </form>

        <div className="login-link">
          Already have an account? <Link to="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
};

export default Register;