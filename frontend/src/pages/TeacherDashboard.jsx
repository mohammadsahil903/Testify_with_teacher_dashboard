import { useState, useEffect } from 'react';
import axios from '../api/axiosConfig';
import { useAuth } from '../context/AuthContext';
import '../styles/teacher.css';

const TeacherDashboard = () => {
  const [exams, setExams] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [students, setStudents] = useState([]);
  const [assignedStudents, setAssignedStudents] = useState([]);
  const [results, setResults] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedExamForStudents, setSelectedExamForStudents] = useState(null);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [selectedExamForAssign, setSelectedExamForAssign] = useState(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState(null);
  const [cheatingPhotos, setCheatingPhotos] = useState([]);
  const [selectedStudentForPhotos, setSelectedStudentForPhotos] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [showPhotosModal, setShowPhotosModal] = useState(false);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  

  const { user, logout } = useAuth();

  useEffect(() => {
    fetchExams();
    fetchTemplates();
    fetchStudents();
  }, []);

  const fetchExams = async () => {
    try { const res = await axios.get('/exams/'); setExams(res.data); }
    catch (err) { console.error(err); }
  };

  const fetchTemplates = async () => {
    try { const res = await axios.get('/exams/templates/'); setTemplates(res.data); }
    catch (err) { console.error(err); }
  };

  const fetchStudents = async () => {
    try { const res = await axios.get('/assignments/teacher/students/'); setStudents(res.data); }
    catch (err) { console.error(err); }
  };

  const handleCreateFromTemplate = async () => {
    if (!selectedTemplate) return;
    try {
      await axios.post('/exams/create-from-template/', { template_id: selectedTemplate });
      setShowCreateModal(false); setSelectedTemplate(''); fetchExams();
    } catch (err) { console.error(err); }
  };

  const handleRemoveStudent = async (examId, studentId) => {
    if (window.confirm('Remove this student from the exam?')) {
      await axios.post('/assignments/remove-student/', { exam_id: examId, student_id: studentId });
      if (selectedExamForStudents === examId) fetchAssignedStudents(examId);
    }
  };

  const fetchAssignedStudents = async (examId) => {
    const res = await axios.get(`/assignments/exam/${examId}/students/`);
    setAssignedStudents(res.data);
  };

  const fetchResultsForExam = async (examId) => {
    const res = await axios.get(`/assignments/teacher/results/${examId}/`);
    setResults(res.data);
    setSelectedExamId(examId);
    setActiveTab('results');
  };

  const openAssignModal = (exam) => {
    setSelectedExamForAssign(exam);
    setSelectedStudentIds([]);
    setShowAssignModal(true);
  };

  const handleStudentToggle = (studentId) => {
    setSelectedStudentIds(prev =>
      prev.includes(studentId) ? prev.filter(id => id !== studentId) : [...prev, studentId]
    );
  };

  const handleAssignExam = async () => {
    if (!selectedExamForAssign || selectedStudentIds.length === 0) return;
    try {
      await axios.post('/assignments/assign-exam/', {
        exam_id: selectedExamForAssign.id, student_ids: selectedStudentIds,
      });
      alert('Exam assigned successfully');
      setShowAssignModal(false);
    } catch (err) { alert('Error assigning exam'); }
  };

  // ── Fetch cheating photos ──────────────────────────────────────────────────
  const viewCheatingPhotos = async (examId, studentEmail) => {
    setLoadingPhotos(true);
    setSelectedStudentForPhotos(studentEmail);
    setCheatingPhotos([]);
    
    setShowPhotosModal(true);

    // Get session id for this student + exam
    try {
      const sessRes = await axios.get(`/proctor/exam/${examId}/sessions/`);
      const session = sessRes.data.find(s => s.student === studentEmail);
      if (session) setSelectedSessionId(session.session_id);
    } catch (err) { console.error(err); }

    try {
      const res = await axios.get(`/proctor/cheating-photos/${examId}/${studentEmail}/`);
      const photos = res.data.photos || [];
      const withImages = await Promise.all(
        photos.map(async (photo) => {
          try {
            const imgRes = await axios.get(`/proctor/cheating-image/${photo.filename}/`);
            return { ...photo, image: imgRes.data.image };
          } catch { return { ...photo, image: null }; }
        })
      );
      setCheatingPhotos(withImages);
    } catch (err) { console.error(err); }
    finally { setLoadingPhotos(false); }
  };

 

  const violationLabel = (type) => ({
    multiple_persons: '👥 Multiple Persons',
    phone_detected:   '📱 Phone Detected',
    unknown_face:     '❓ Unknown Face',
    gaze_off:         '👁️ Gaze Off Screen',
    face_absent:      '🚫 Face Absent',
  }[type] || type);

  const violationColor = (type) => ({
    multiple_persons: '#ef4444',
    phone_detected:   '#f97316',
    unknown_face:     '#8b5cf6',
    gaze_off:         '#eab308',
    face_absent:      '#6b7280',
  }[type] || '#374151');

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <>
            <div className="dashboard-stats">
              <div className="stat-card"><h3>{exams.length}</h3><p>Total Exams</p></div>
              <div className="stat-card"><h3>{students.length}</h3><p>Students</p></div>
              <div className="stat-card"><h3>0</h3><p>Live Exams</p></div>
            </div>
            <div className="stat-actions">
              <button className="btn-primary" onClick={() => setShowCreateModal(true)}>Create New Exam</button>
              <button className="btn-secondary" onClick={() => setActiveTab('results')}>View Analytics</button>
            </div>
            <div className="recent-exams">
              <h3>Recent Exams</h3>
              {exams.length === 0 ? <p>No exams created yet.</p> : (
                exams.slice(0, 5).map(exam => (
                  <div key={exam.id} className="exam-item">
                    <div className="exam-info">
                      <div className="exam-title">{exam.title}</div>
                      <div className="exam-meta">Created {new Date().toLocaleDateString()}</div>
                    </div>
                    <div className="exam-status status-draft">Draft</div>
                  </div>
                ))
              )}
            </div>
          </>
        );

      case 'myExams':
        return (
          <div>
            <h2>My Exams</h2>
            {exams.length === 0 ? <p>No exams created yet.</p> : (
              exams.map(exam => (
                <div key={exam.id} className="exam-item">
                  <div className="exam-info">
                    <div className="exam-title">{exam.title}</div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="btn-secondary" onClick={() => {
                      setSelectedExamForStudents(exam.id);
                      fetchAssignedStudents(exam.id);
                      setActiveTab('students');
                    }}>View Students</button>
                    <button className="btn-secondary" onClick={() => fetchResultsForExam(exam.id)}>
                      View Results
                    </button>
                    <button className="btn-primary" onClick={() => openAssignModal(exam)}>Assign</button>
                  </div>
                </div>
              ))
            )}
          </div>
        );

      case 'students':
        return (
          <div>
            <h2>Students assigned to exam</h2>
            {assignedStudents.length === 0 ? <p>No students assigned.</p> : (
              <table className="students-table">
                <thead><tr><th>Email</th><th>Action</th></tr></thead>
                <tbody>
                  {assignedStudents.map(student => (
                    <tr key={student.id}>
                      <td>{student.email}</td>
                      <td>
                        <button className="btn-secondary"
                          onClick={() => handleRemoveStudent(selectedExamForStudents, student.id)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );

      case 'results':
        return (
          <div>
            <h2>Results</h2>
            {results && results.length > 0 ? (
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Score</th>
                    <th>Percentage</th>
                    <th>Submitted At</th>
                    <th>Proctoring</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map(r => (
                    <tr key={r.student_email}>
                      <td>{r.student_email}</td>
                      <td>{r.score}/{r.total}</td>
                      <td>{r.percentage}%</td>
                      <td>{new Date(r.submitted_at).toLocaleString()}</td>
                      <td>
                        <button onClick={() => viewCheatingPhotos(selectedExamId, r.student_email)}
                          style={{ padding:'0.3rem 0.7rem', background:'#ef4444', color:'white',
                            border:'none', borderRadius:'0.4rem', cursor:'pointer', fontSize:'0.8rem' }}>
                          🔍 View Violations
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>No results available. Click "View Results" on an exam first.</p>
            )}
          </div>
        );

      default: return null;
    }
  };

  return (
    <div className="teacher-dashboard">
      <div className="sidebar">
        <div className="logo">Testify</div>
        <ul>
          <li className={activeTab === 'dashboard' ? 'active' : ''} onClick={() => setActiveTab('dashboard')}>Dashboard</li>
          <li className={activeTab === 'myExams' ? 'active' : ''} onClick={() => setActiveTab('myExams')}>My Exams</li>
          <li onClick={() => setShowCreateModal(true)}>Create Exam</li>
          <li className={activeTab === 'students' ? 'active' : ''} onClick={() => setActiveTab('students')}>Students</li>
          <li className={activeTab === 'results' ? 'active' : ''} onClick={() => setActiveTab('results')}>Results & Analytics</li>
          <li onClick={() => setActiveTab('settings')}>Settings</li>
          <li className="signout" onClick={logout}>Sign out</li>
        </ul>
      </div>

      <div className="main-content">
        <div className="header">
          <h1>Welcome, {user?.name || 'Teacher'}</h1>
          <p>{new Date().toLocaleDateString(undefined, { weekday:'long', month:'long', day:'numeric' })}</p>
        </div>
        {renderContent()}
      </div>

      {/* Create Exam Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h3>Select Exam</h3>
            <select value={selectedTemplate} onChange={e => setSelectedTemplate(e.target.value)}>
              <option value="">Choose an exam</option>
              {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            <div className="modal-actions">
              <button className="btn-primary" onClick={handleCreateFromTemplate}>Create</button>
              <button className="btn-secondary" onClick={() => setShowCreateModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Modal */}
      {showAssignModal && (
        <div className="modal-overlay" onClick={() => setShowAssignModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h3>Assign Exam: {selectedExamForAssign?.title}</h3>
            <p>Select students to assign:</p>
            {students.length === 0 ? <p>No students following you yet.</p> : (
              <div style={{ maxHeight:'300px', overflowY:'auto' }}>
                {students.map(student => (
                  <label key={student.id} style={{ display:'block', margin:'8px 0' }}>
                    <input type="checkbox"
                      checked={selectedStudentIds.includes(student.id)}
                      onChange={() => handleStudentToggle(student.id)} />
                    {' '}{student.email}
                  </label>
                ))}
              </div>
            )}
            <div className="modal-actions">
              <button className="btn-primary" onClick={handleAssignExam} disabled={selectedStudentIds.length === 0}>Assign</button>
              <button className="btn-secondary" onClick={() => setShowAssignModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Violations + Terminate Modal */}
      {showPhotosModal && (
        <div className="modal-overlay" onClick={() => setShowPhotosModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}
            style={{ maxWidth:'800px', width:'90vw', maxHeight:'80vh', overflowY:'auto' }}>

            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1rem' }}>
  <h3 style={{ margin:0 }}>🔍 Violations — {selectedStudentForPhotos}</h3>
</div>

            {loadingPhotos ? (
              <p style={{ textAlign:'center', padding:'2rem' }}>Loading photos...</p>
            ) : cheatingPhotos.length === 0 ? (
              <p style={{ color:'#6b7280', textAlign:'center', padding:'2rem' }}>
                ✅ No violations detected for this student.
              </p>
            ) : (
              <>
                <p style={{ color:'#ef4444', marginBottom:'1rem' }}>
                  Total violations: <strong>{cheatingPhotos.length}</strong>
                </p>
                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(220px, 1fr))', gap:'1rem' }}>
                  {cheatingPhotos.map((photo, i) => (
                    <div key={i} style={{ border:`2px solid ${violationColor(photo.violation_type)}`,
                      borderRadius:'0.5rem', overflow:'hidden', background:'#1f2937' }}>
                      {photo.image ? (
                        <img src={photo.image} alt={photo.violation_type} style={{ width:'100%', display:'block' }} />
                      ) : (
                        <div style={{ height:'150px', display:'flex', alignItems:'center',
                          justifyContent:'center', color:'#6b7280' }}>Image unavailable</div>
                      )}
                      <div style={{ padding:'0.5rem' }}>
                        <span style={{ background:violationColor(photo.violation_type), color:'white',
                          padding:'0.2rem 0.5rem', borderRadius:'0.3rem', fontSize:'0.75rem' }}>
                          {violationLabel(photo.violation_type)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div style={{ marginTop:'1rem', textAlign:'right' }}>
              <button className="btn-secondary" onClick={() => setShowPhotosModal(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeacherDashboard;