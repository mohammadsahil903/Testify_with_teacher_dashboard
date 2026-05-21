from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/auth/', include('accounts.urls')),
    path('api/exams/', include('exams.urls')),
    path('api/assignments/', include('assignments.urls')),
    path('api/results/', include('results.urls')),
    path('api/proctor/', include('proctoring.urls')),  # ← NEW: AI proctoring API
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
