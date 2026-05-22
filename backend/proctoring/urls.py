from django.urls import path
from . import views

urlpatterns = [
    path('start-session/', views.start_session),
    path('end-session/', views.end_session),
    path('analyze-frame/', views.analyze_frame),
    path('violations/<int:session_id>/', views.session_violations),
    path('exam/<int:exam_id>/sessions/', views.exam_sessions),
    path('cheating-photos/<int:exam_id>/<str:student_email>/', views.cheating_photos),
    path('cheating-image/<str:filename>/', views.serve_cheating_image),
]