import base64
import datetime
import os
import pickle
import numpy as np
import cv2
import logging

from django.conf import settings
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.parsers import MultiPartParser, JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from exams.models import Exam
from .models import ProctoringSession, ProctoringViolation

logger = logging.getLogger(__name__)

# ─── Lazy-load heavy AI libraries so Django starts even without them ───────────
def _load_ai_modules():
    try:
        import face_recognition
        from ultralytics import YOLO
        import mediapipe as mp
        return face_recognition, YOLO, mp
    except ImportError as e:
        logger.warning(f"AI libraries not available: {e}")
        return None, None, None

# ─── Load face encodings once at startup ──────────────────────────────────────
_known_encodings = []
_known_names = []
_encodings_loaded = False

def _load_encodings():
    global _known_encodings, _known_names, _encodings_loaded
    if _encodings_loaded:
        return

    dataset_path = str(settings.DATASET_DIR)
    face_recognition, _, _ = _load_ai_modules()
    if face_recognition is None or not os.path.exists(dataset_path):
        _encodings_loaded = True
        return

    for person_name in os.listdir(dataset_path):
        person_folder = os.path.join(dataset_path, person_name)
        if not os.path.isdir(person_folder):
            continue
        for img_name in os.listdir(person_folder):
            img_path = os.path.join(person_folder, img_name)
            try:
                image = face_recognition.load_image_file(img_path)
                encodings = face_recognition.face_encodings(image)
                if encodings:
                    _known_encodings.append(encodings[0])
                    _known_names.append(person_name)
            except Exception as ex:
                logger.error(f"Error loading face: {img_path} — {ex}")

    _encodings_loaded = True
    logger.info(f"Loaded {len(_known_names)} face encodings")


# ──────────────────────────────────────────────────────────────────────────────
# API: Start proctoring session
# ──────────────────────────────────────────────────────────────────────────────
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def start_session(request):
    """
    Called when student starts an exam.
    Creates a ProctoringSession record.
    POST body: { "exam_id": <int> }
    """
    if request.user.role != 'student':
        return Response({'error': 'Only students can start proctoring'}, status=403)

    exam_id = request.data.get('exam_id')
    try:
        exam = Exam.objects.get(id=exam_id)
    except Exam.DoesNotExist:
        return Response({'error': 'Exam not found'}, status=404)

    session, created = ProctoringSession.objects.get_or_create(
        student=request.user,
        exam=exam,
        defaults={'is_active': True}
    )
    if not created:
        session.is_active = True
        session.save()

    return Response({'session_id': session.id, 'created': created})


# ──────────────────────────────────────────────────────────────────────────────
# API: End proctoring session
# ──────────────────────────────────────────────────────────────────────────────
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def end_session(request):
    """
    Called when student submits exam.
    POST body: { "session_id": <int> }
    """
    session_id = request.data.get('session_id')
    try:
        session = ProctoringSession.objects.get(id=session_id, student=request.user)
        session.is_active = False
        session.ended_at = datetime.datetime.utcnow()
        session.save()
        return Response({'msg': 'Session ended'})
    except ProctoringSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=404)


# ──────────────────────────────────────────────────────────────────────────────
# API: Analyze a webcam frame
# ──────────────────────────────────────────────────────────────────────────────
@api_view(['POST'])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, JSONParser])
def analyze_frame(request):
    """
    Receives a base64 frame from React, runs AI checks, saves violations.
    POST body (JSON): {
        "session_id": <int>,
        "frame": "<base64 jpeg string>"
    }
    Returns: {
        "violations": [...],
        "suspicion_score": <float 0-1>,
        "recognized_name": <str>
    }
    """
    face_recognition, YOLO, mp = _load_ai_modules()
    if face_recognition is None:
        return Response({
            'violations': [],
            'suspicion_score': 0.0,
            'recognized_name': 'AI_UNAVAILABLE',
            'warning': 'AI libraries not installed. Install requirements first.'
        })

    _load_encodings()

    session_id = request.data.get('session_id')
    frame_b64 = request.data.get('frame', '')

    # Decode the base64 frame from React
    try:
        if ',' in frame_b64:
            frame_b64 = frame_b64.split(',')[1]
        img_bytes = base64.b64decode(frame_b64)
        np_arr = np.frombuffer(img_bytes, np.uint8)
        frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Invalid image")
    except Exception as e:
        return Response({'error': f'Invalid frame: {e}'}, status=400)

    # Get proctoring session
    try:
        session = ProctoringSession.objects.get(id=session_id, student=request.user)
    except ProctoringSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=404)

    violations = []
    recognized_name = 'Unknown'
    person_count = 0
    phone_detected = False
    gaze_off = False

    small = cv2.resize(frame, (320, 240))

    # ── YOLO: detect persons and phones ───────────────────────────────────────
    try:
        yolo_model = YOLO(str(settings.PROCTORING_DIR / 'yolov8n.pt'))
        results = yolo_model(small, verbose=False)

        for r in results:
            for box in r.boxes:
                cls = int(box.cls[0])
                if cls == 0:   # person
                    person_count += 1
                elif cls == 67:  # phone
                    phone_detected = True
    except Exception as e:
        logger.warning(f"YOLO error: {e}")

    # ── Face recognition ──────────────────────────────────────────────────────
    try:
        rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        face_locations = face_recognition.face_locations(rgb)
        face_encodings = face_recognition.face_encodings(rgb, face_locations)

        if face_encodings and _known_encodings:
            distances = face_recognition.face_distance(_known_encodings, face_encodings[0])
            best = np.argmin(distances)
            if distances[best] < 0.5:
                recognized_name = _known_names[best]
            else:
                recognized_name = 'Unknown'
    except Exception as e:
        logger.warning(f"Face recognition error: {e}")

    # ── MediaPipe gaze check ───────────────────────────────────────────────────
    try:
        mp_face_mesh = mp.solutions.face_mesh
        with mp_face_mesh.FaceMesh(max_num_faces=1) as face_mesh:
            rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
            result = face_mesh.process(rgb_small)
            if result.multi_face_landmarks:
                lm = result.multi_face_landmarks[0].landmark
                lx = lm[33].x * 320
                rx = lm[263].x * 320
                nx = lm[1].x * 320
                center = (lx + rx) / 2
                gaze_off = abs(nx - center) > 20
    except Exception as e:
        logger.warning(f"MediaPipe error: {e}")

    # ── Build violations list ──────────────────────────────────────────────────
    face_absent = person_count == 0

    if face_absent:
        violations.append('face_absent')
    if person_count > 1:
        violations.append('multiple_persons')
    if phone_detected:
        violations.append('phone_detected')
    if gaze_off:
        violations.append('gaze_off')
    if recognized_name == 'Unknown' and not face_absent:
        violations.append('unknown_face')

    # Simple suspicion score (0-1)
    suspicion_score = min(len(violations) * 0.25, 1.0)

    # ── Save violations to DB ──────────────────────────────────────────────────
    for v in violations:
        ProctoringViolation.objects.create(
            session=session,
            violation_type=v,
            suspicion_score=suspicion_score,
        )

    if violations:
        logger.warning(f"Violations for {request.user.email}: {violations} (score={suspicion_score:.2f})")

    return Response({
        'violations': violations,
        'suspicion_score': suspicion_score,
        'recognized_name': recognized_name,
        'person_count': person_count,
    })


# ──────────────────────────────────────────────────────────────────────────────
# API: Get violations for a session (teacher view)
# ──────────────────────────────────────────────────────────────────────────────
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def session_violations(request, session_id):
    """
    Teacher can view all violations for a session.
    GET /api/proctor/violations/<session_id>/
    """
    if request.user.role != 'teacher':
        return Response({'error': 'Not allowed'}, status=403)

    try:
        session = ProctoringSession.objects.get(id=session_id)
    except ProctoringSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=404)

    violations = ProctoringViolation.objects.filter(session=session).order_by('-detected_at')
    data = [{
        'type': v.violation_type,
        'score': v.suspicion_score,
        'at': v.detected_at,
    } for v in violations]

    return Response({
        'student': session.student.email,
        'exam': session.exam.title,
        'violations': data,
        'total': len(data),
    })


# ──────────────────────────────────────────────────────────────────────────────
# API: Get all sessions for an exam (teacher view)
# ──────────────────────────────────────────────────────────────────────────────
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def exam_sessions(request, exam_id):
    """
    Teacher views proctoring summary for all students in an exam.
    GET /api/proctor/exam/<exam_id>/sessions/
    """
    if request.user.role != 'teacher':
        return Response({'error': 'Not allowed'}, status=403)

    sessions = ProctoringSession.objects.filter(
        exam__id=exam_id,
        exam__teacher=request.user
    ).select_related('student', 'exam')

    data = []
    for s in sessions:
        violation_count = ProctoringViolation.objects.filter(session=s).count()
        data.append({
            'session_id': s.id,
            'student': s.student.email,
            'started_at': s.started_at,
            'violations': violation_count,
        })

    return Response(data)
