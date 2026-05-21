# Testify — Online Exam & Proctoring System

## Project Structure

```
Testify_Integrated/
├── backend/                  # Django REST API + AI Proctoring
│   ├── accounts/             # User registration & login (JWT)
│   ├── exams/                # Exam & question management
│   ├── results/              # Exam submission & grading
│   ├── assignments/          # Student-teacher follow & exam assignment
│   ├── proctoring/           # ← AI integration (NEW)
│   │   ├── models.py         # ProctoringSession, ProctoringViolation
│   │   ├── views.py          # analyze_frame, start/end session
│   │   ├── urls.py
│   │   ├── main.py           # Standalone AI (OpenCV + YOLO + FaceNet)
│   │   ├── main_with_ml.py   # AI with ML suspicion scoring
│   │   ├── train.py          # Train face encodings
│   │   └── analyze_logs.py   # Log analyzer
│   ├── dataset/              # Face images (one folder per student)
│   ├── cheating/             # Saved violation frames
│   ├── logs/                 # Proctoring logs
│   ├── ml/                   # model.pkl + scaler.pkl (ML mode)
│   └── manage.py
│
└── frontend/                 # React + Vite
    └── src/
        ├── pages/
        │   ├── ExamPage.jsx  # ← Now sends webcam frames to Django
        │   ├── StudentDashboard.jsx
        │   ├── TeacherDashboard.jsx
        │   ├── Login.jsx
        │   └── Register.jsx
        └── ...
```

---

## How Integration Works

```
React (ExamPage)
   │  every 5 seconds: sends webcam frame (base64)
   ▼
Django /api/proctor/analyze-frame/
   │  runs: YOLO + face_recognition + MediaPipe
   ▼
Saves violations → ProctoringViolation (DB)
   │
   └─► Returns violations + suspicion_score → React shows warning
```

---

## Setup & Run

### 1. Backend

```bash
cd backend

# Create virtual environment
python -m venv venv
venv\Scripts\activate          # Windows
# source venv/bin/activate     # Mac/Linux

# Install dependencies
pip install -r requirements.txt

# Run migrations
python manage.py makemigrations
python manage.py migrate

# Load exam question templates
python manage.py load_questions_from_json

# (Optional) Create admin user
python manage.py createsuperuser

# Start server
python manage.py runserver
```

Backend runs at: http://127.0.0.1:8000

### 2. Frontend

```bash
cd frontend

npm install
npm run dev
```

Frontend runs at: http://localhost:5173

---

## API Endpoints

### Auth
| Method | URL | Description |
|--------|-----|-------------|
| POST | /api/auth/register/ | Register user |
| POST | /api/auth/login/ | Login, get JWT token |

### Exams
| Method | URL | Description |
|--------|-----|-------------|
| GET | /api/exams/ | Teacher: list own exams |
| GET | /api/exams/templates/ | List exam templates |
| POST | /api/exams/create-from-template/ | Create exam from template |
| GET | /api/exams/{id}/questions/ | Get exam questions |

### Proctoring (NEW)
| Method | URL | Description |
|--------|-----|-------------|
| POST | /api/proctor/start-session/ | Start proctoring session |
| POST | /api/proctor/end-session/ | End session on submit |
| POST | /api/proctor/analyze-frame/ | Send webcam frame for AI analysis |
| GET | /api/proctor/violations/{session_id}/ | Teacher: view violations |
| GET | /api/proctor/exam/{exam_id}/sessions/ | Teacher: all sessions for exam |

---

## Face Dataset Setup (for proctoring)

Put student face images in `backend/dataset/`:
```
backend/dataset/
├── student_name_1/
│   ├── photo1.jpg
│   └── photo2.jpg
└── student_name_2/
    └── photo1.jpg
```

Then train encodings:
```bash
cd backend/proctoring
python train.py
```

---

## Running Standalone AI (without Django)

```bash
cd backend/proctoring

# Without ML
python main.py

# With ML suspicion scoring
python main_with_ml.py

# Analyze logs
python analyze_logs.py
```
