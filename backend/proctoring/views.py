import base64
import datetime
import os
import numpy as np
import cv2
import logging

from django.conf import settings
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from exams.models import Exam
from .models import ProctoringSession, ProctoringViolation

logger = logging.getLogger(__name__)

_known_encodings = []
_known_names = []
_encodings_loaded = False
_last_capture_time = {}

CHEATING_DIR = os.path.join(settings.BASE_DIR, 'cheating')
os.makedirs(CHEATING_DIR, exist_ok=True)


def save_cheating_frame(frame, reason, session_id):
    global _last_capture_time
    now = datetime.datetime.now()
    last = _last_capture_time.get(session_id, datetime.datetime.min)
    if (now - last).total_seconds() < 3:
        return
    _last_capture_time[session_id] = now
    timestamp = now.strftime('%Y%m%d_%H%M%S')
    filename = f"{reason}_session{session_id}_{timestamp}.jpg"
    filepath = os.path.join(CHEATING_DIR, filename)
    cv2.imwrite(filepath, frame)
    logger.warning(f"Cheating frame saved: {filename}")


def _load_encodings():
    global _known_encodings, _known_names, _encodings_loaded
    if _encodings_loaded:
        return
    try:
        import pickle
        encodings_path = os.path.join(settings.BASE_DIR, 'proctoring', 'encodings.pkl')
        if os.path.exists(encodings_path):
            with open(encodings_path, 'rb') as f:
                data = pickle.load(f)
                if isinstance(data, tuple):
                    _known_encodings, _known_names = data
    except Exception as e:
        logger.warning(f"Could not load encodings.pkl: {e}")
    _encodings_loaded = True
    logger.info(f"Loaded {len(_known_names)} face encodings")


_face_cascade = None
_eye_cascade  = None

def _get_cascades():
    global _face_cascade, _eye_cascade
    if _face_cascade is None:
        _face_cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        )
        _eye_cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + 'haarcascade_eye.xml'
        )
    return _face_cascade, _eye_cascade


def _check_gaze_opencv(gray, face):
    try:
        x, y, w, h = face
        _, eye_cascade = _get_cascades()
        roi_gray = gray[y:y+h, x:x+w]
        eyes = eye_cascade.detectMultiScale(roi_gray, 1.1, 4)
        if len(eyes) < 2:
            return False
        eyes = sorted(eyes, key=lambda e: e[0])
        left_cx  = eyes[0][0] + eyes[0][2] // 2
        right_cx = eyes[1][0] + eyes[1][2] // 2
        avg_eye_x = (left_cx + right_cx) // 2
        face_center = w // 2
        return abs(avg_eye_x - face_center) > (w * 0.25)
    except:
        return False


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def start_session(request):
    exam_id = request.data.get('exam_id')
    try:
        exam = Exam.objects.get(id=exam_id)
    except Exam.DoesNotExist:
        return Response({'error': 'Exam not found'}, status=404)
    session, created = ProctoringSession.objects.get_or_create(
        student=request.user, exam=exam,
        defaults={'is_active': True}
    )
    if not created:
        session.is_active = True
        session.save()
    return Response({'session_id': session.id})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def end_session(request):
    session_id = request.data.get('session_id')
    try:
        session = ProctoringSession.objects.get(id=session_id, student=request.user)
        session.is_active = False
        session.ended_at = datetime.datetime.now(datetime.timezone.utc)
        session.save()
        return Response({'msg': 'Session ended'})
    except ProctoringSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=404)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@parser_classes([JSONParser])
def analyze_frame(request):
    session_id = request.data.get('session_id')
    frame_b64  = request.data.get('frame', '')

    try:
        if ',' in frame_b64:
            frame_b64 = frame_b64.split(',')[1]
        img_bytes = base64.b64decode(frame_b64)
        np_arr    = np.frombuffer(img_bytes, np.uint8)
        frame     = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Invalid image")
    except Exception as e:
        return Response({'violations': [], 'suspicion_score': 0.0, 'recognized_name': 'ERROR'})

    try:
        session = ProctoringSession.objects.get(id=session_id, student=request.user)
    except ProctoringSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=404)

    violations      = []
    recognized_name = 'NO_DATASET'
    person_count    = 0
    phone_detected  = False
    gaze_off        = False
    face_absent     = False

    small = cv2.resize(frame, (320, 240))
    gray  = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)

    face_cascade, _ = _get_cascades()
    faces = face_cascade.detectMultiScale(gray, 1.1, 4, minSize=(40, 40))
    person_count = len(faces)

    if person_count == 0:
        face_absent = True
    elif person_count == 1:
        gaze_off = _check_gaze_opencv(gray, faces[0])

    yolo_path = os.path.join(settings.BASE_DIR, 'proctoring', 'yolov8n.pt')
    if os.path.exists(yolo_path) and os.path.getsize(yolo_path) > 1_000_000:
        try:
            from ultralytics import YOLO
            yolo = YOLO(yolo_path)
            results = yolo(small, verbose=False)
            yolo_persons = 0
            for r in results:
                for box in r.boxes:
                    cls = int(box.cls[0])
                    if cls == 0:
                        yolo_persons += 1
                    elif cls == 67:
                        phone_detected = True
            if yolo_persons > person_count:
                person_count = yolo_persons
        except Exception as e:
            logger.warning(f"YOLO error: {e}")

    try:
        import face_recognition
        _load_encodings()
        rgb  = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        locs = face_recognition.face_locations(rgb, model='hog')
        encs = face_recognition.face_encodings(rgb, locs)

        if not locs:
            face_absent = True
            recognized_name = 'NO_FACE'
        elif encs:
            if _known_encodings:
                distances = face_recognition.face_distance(_known_encodings, encs[0])
                best = int(np.argmin(distances))
                if distances[best] < 0.5:
                    recognized_name = _known_names[best]
                    safe_name = request.user.email.replace('@','_').replace('.','_')
                    if recognized_name != safe_name:
                        recognized_name = 'MISMATCH'
                else:
                    recognized_name = 'Unknown'
            else:
                recognized_name = 'NO_DATASET'
    except Exception as e:
        logger.warning(f"Face recognition error: {e}")

    if face_absent or person_count == 0:
        violations.append('face_absent')
        save_cheating_frame(small, 'face_absent', session_id)

    if person_count > 1:
        violations.append('multiple_persons')
        save_cheating_frame(small, 'multiple_persons', session_id)

    if phone_detected:
        violations.append('phone_detected')
        save_cheating_frame(small, 'phone_detected', session_id)

    if gaze_off:
        violations.append('gaze_off')
        save_cheating_frame(small, 'gaze_off', session_id)

    if recognized_name in ('Unknown', 'MISMATCH') and not face_absent:
        violations.append('unknown_face')
        save_cheating_frame(small, 'unknown_face', session_id)

    suspicion_score = round(min(len(violations) * 0.25, 1.0), 2)

    for v in violations:
        try:
            ProctoringViolation.objects.create(
                session=session,
                violation_type=v,
                suspicion_score=suspicion_score,
            )
        except Exception:
            pass

    return Response({
        'violations':      violations,
        'suspicion_score': suspicion_score,
        'recognized_name': recognized_name,
        'person_count':    person_count,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def session_violations(request, session_id):
    if request.user.role != 'teacher':
        return Response({'error': 'Not allowed'}, status=403)
    try:
        session = ProctoringSession.objects.get(id=session_id)
    except ProctoringSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=404)
    violations = ProctoringViolation.objects.filter(
        session=session).order_by('-detected_at')
    data = [{'type': v.violation_type, 'score': v.suspicion_score,
              'at': v.detected_at} for v in violations]
    return Response({'student': session.student.email,
                     'exam': session.exam.title,
                     'violations': data, 'total': len(data)})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def exam_sessions(request, exam_id):
    if request.user.role != 'teacher':
        return Response({'error': 'Not allowed'}, status=403)
    sessions = ProctoringSession.objects.filter(
        exam__id=exam_id, exam__teacher=request.user
    ).select_related('student', 'exam')
    data = []
    for s in sessions:
        count = ProctoringViolation.objects.filter(session=s).count()
        data.append({'session_id': s.id, 'student': s.student.email,
                     'started_at': s.started_at, 'violations': count})
    return Response(data)


# ─────────────────────────────────────────────────────────────────────────────
# NEW: Cheating photos for teacher
# ─────────────────────────────────────────────────────────────────────────────
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def cheating_photos(request, exam_id, student_email):
    if request.user.role != 'teacher':
        return Response({'error': 'Not allowed'}, status=403)

    try:
        from accounts.models import User
        student = User.objects.get(email=student_email)
        session = ProctoringSession.objects.get(student=student, exam__id=exam_id)
    except Exception:
        return Response({'photos': [], 'total': 0})

    session_prefix = f"session{session.id}_"
    photos = []

    if os.path.exists(CHEATING_DIR):
        for filename in sorted(os.listdir(CHEATING_DIR)):
            if session_prefix in filename:
                violation_type = filename.split('_session')[0]
                photos.append({
                    'filename': filename,
                    'violation_type': violation_type,
                })

    return Response({'photos': photos, 'total': len(photos)})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def serve_cheating_image(request, filename):
    if request.user.role != 'teacher':
        return Response({'error': 'Not allowed'}, status=403)

    filepath = os.path.join(CHEATING_DIR, filename)

    # Security check
    if not os.path.abspath(filepath).startswith(os.path.abspath(CHEATING_DIR)):
        return Response({'error': 'Invalid path'}, status=400)

    if not os.path.exists(filepath):
        return Response({'error': 'File not found'}, status=404)

    with open(filepath, 'rb') as f:
        img_data = base64.b64encode(f.read()).decode('utf-8')

    return Response({
        'image': f"data:image/jpeg;base64,{img_data}",
        'filename': filename,
    })