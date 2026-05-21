from django.db import models
from accounts.models import User
from exams.models import Exam


class ProctoringSession(models.Model):
    """Tracks a single proctoring session for a student taking an exam."""
    student = models.ForeignKey(User, on_delete=models.CASCADE, related_name='proctoring_sessions')
    exam = models.ForeignKey(Exam, on_delete=models.CASCADE, related_name='proctoring_sessions')
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('student', 'exam')

    def __str__(self):
        return f"{self.student.email} - {self.exam.title}"


class ProctoringViolation(models.Model):
    """Stores each violation detected by the AI during an exam."""
    VIOLATION_TYPES = [
        ('unknown_face', 'Unknown Face'),
        ('multiple_persons', 'Multiple Persons'),
        ('phone_detected', 'Phone Detected'),
        ('gaze_off', 'Gaze Off Screen'),
        ('eyes_closed', 'Eyes Closed'),
        ('face_absent', 'Face Absent'),
        ('ml_suspicious', 'ML Suspicious Behavior'),
    ]

    session = models.ForeignKey(ProctoringSession, on_delete=models.CASCADE, related_name='violations')
    violation_type = models.CharField(max_length=30, choices=VIOLATION_TYPES)
    suspicion_score = models.FloatField(default=0.0)
    frame_image = models.ImageField(upload_to='proctoring_frames/', null=True, blank=True)
    detected_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.violation_type} @ {self.detected_at}"
