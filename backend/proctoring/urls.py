from django.urls import path
from . import views

urlpatterns = [
    path('start-session/', views.start_session, name='start_session'),
    path('end-session/', views.end_session, name='end_session'),
    path('analyze-frame/', views.analyze_frame, name='analyze_frame'),
    path('violations/<int:session_id>/', views.session_violations, name='session_violations'),
    path('exam/<int:exam_id>/sessions/', views.exam_sessions, name='exam_sessions'),
]
